"""Independent native revision/settings inventory; no document-engine import or repair."""
from __future__ import annotations

import argparse
import copy
from datetime import datetime
import importlib.util
import json
from pathlib import Path
import posixpath
import sys
from xml.etree import ElementTree as ET

_PATH = Path(__file__).resolve().parent.parent / 'structural-proof' / 'opc.py'
_SPEC = importlib.util.spec_from_file_location('_tracked_batch_structural_opc', _PATH)
assert _SPEC is not None and _SPEC.loader is not None
base = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = base
_SPEC.loader.exec_module(base)
Refusal, W, R = base.Refusal, base.W, base.R
MAX_INVENTORY = 2 * 1024 * 1024
MAX_CARRIERS = 10_000
DATE_WARNING = 'Tracked-revision date attributes may use the execution clock; compare revision ids, authors, types, text, and anchors across separate executions.'
REVISION_KINDS = {
    'ins', 'del', 'moveFrom', 'moveTo', 'moveFromRangeStart', 'moveFromRangeEnd',
    'moveToRangeStart', 'moveToRangeEnd', 'customXmlInsRangeStart', 'customXmlInsRangeEnd',
    'customXmlDelRangeStart', 'customXmlDelRangeEnd', 'customXmlMoveFromRangeStart',
    'customXmlMoveFromRangeEnd', 'customXmlMoveToRangeStart', 'customXmlMoveToRangeEnd',
    'cellIns', 'cellDel', 'cellMerge', 'numberingChange', 'pPrChange', 'rPrChange',
    'sectPrChange', 'tblPrChange', 'tblGridChange', 'trPrChange', 'tcPrChange',
}


def _tracking(package):
    rel_name = posixpath.join(posixpath.dirname(package.main), '_rels', posixpath.basename(package.main) + '.rels')
    links = []
    for rel in package.roots.get(rel_name, []):
        if rel.get('Type') == R + '/settings':
            if rel.get('TargetMode', 'Internal') != 'Internal':
                raise Refusal('unsupported_settings_part')
            links.append(posixpath.normpath(posixpath.join(posixpath.dirname(package.main), rel.get('Target', ''))).lstrip('/'))
    if len(links) > 1:
        raise Refusal('ambiguous_settings_part')
    if not links:
        return {'partUri': None, 'state': 'absent', 'nodeSha256': None, 'subtree': None}
    part = links[0]
    root = package.roots.get(part)
    if root is None or root.tag != '{' + W + '}settings':
        raise Refusal('unsupported_settings_part')
    nodes = [n for n in root.iter() if n.tag == '{' + W + '}trackRevisions']
    if len(nodes) > 1:
        raise Refusal('ambiguous_tracking_setting')
    if not nodes:
        return {'partUri': '/' + part, 'state': 'absent', 'nodeSha256': None, 'subtree': None}
    node = nodes[0]
    if node not in list(root) or len(node) or node.text:
        raise Refusal('unsupported_tracking_setting')
    value = node.get('{' + W + '}val')
    if value in (None, 'true', '1', 'on'):
        state = 'on'
    elif value in ('false', '0', 'off'):
        state = 'off'
    else:
        raise Refusal('unsupported_tracking_setting')
    subtree = base.xml_tree(node)
    if len(base.canonical(subtree)) > 4096:
        raise Refusal('inventory_limit')
    return {'partUri': '/' + part, 'state': state, 'nodeSha256': base.node_digest(node), 'subtree': subtree}


def inspect_native(data: bytes):
    """Inventory original native metadata at exact package paths, never group by author.

    Descriptor identity includes the part, expanded QName, native identifier, path and
    subtree hash. Native IDs are retained as strings, with no uniqueness assumption across
    carrier families. Actual batch ownership must use an independent before/after delta.
    """
    package = base.read_package(data)
    carriers, protection = [], []
    text_bytes = 0
    for part, root in sorted(package.roots.items()):
        for node, path in base.walk_paths(root):
            name = base.qname(node.tag)
            if name['namespace'] != W:
                continue
            kind = name['localName']
            if kind == 'documentProtection':
                subtree = base.xml_tree(node)
                if len(base.canonical(subtree)) > 4096:
                    raise Refusal('inventory_limit')
                protection.append({'partUri': '/' + part, 'path': path,
                                   'nodeSha256': base.node_digest(node), 'subtree': subtree})
            if kind not in REVISION_KINDS:
                continue
            native_id = node.get('{' + W + '}id')
            author, date = node.get('{' + W + '}author'), node.get('{' + W + '}date')
            if (not isinstance(native_id, str) or not native_id or len(native_id) > 64 or
                    any(c not in '0123456789' for c in native_id) or
                    (author is not None and len(author) > 256) or
                    (date is not None and len(date) > 64)):
                raise Refusal('unsupported_revision_metadata')
            if len(base.canonical(path)) > 8192:
                raise Refusal('inventory_limit')
            text = ''.join(n.text or '' for n in node.iter() if n.tag in ('{' + W + '}t', '{' + W + '}delText'))
            text_bytes += len(text.encode('utf8'))
            if len(carriers) >= MAX_CARRIERS or text_bytes > 1024 * 1024:
                raise Refusal('inventory_limit')
            carriers.append({'partUri': '/' + part, 'path': path, 'qname': name, 'kind': kind,
                             'nativeId': native_id, 'author': author, 'date': date,
                             'nodeSha256': base.node_digest(node), 'text': text,
                             'textSha256': base.digest(text.encode('utf8'))})
    inventory = {'schemaVersion': 1, 'inputSha256': package.input_sha256,
                 'tracking': _tracking(package), 'carriers': carriers, 'protection': protection}
    if len(base.canonical(inventory)) > MAX_INVENTORY:
        raise Refusal('inventory_limit')
    return inventory


def verify_inventory(data: bytes, inventory):
    try:
        equal = isinstance(inventory, dict) and base.canonical(inventory) == base.canonical(inspect_native(data))
    except (TypeError, ValueError, RecursionError):
        raise Refusal('stale_native_inventory') from None
    if not equal:
        raise Refusal('stale_native_inventory')
    return inventory


def require_editable(data: bytes, inventory):
    verify_inventory(data, inventory)
    if inventory['protection']:
        raise Refusal('protected_document_unsupported')
    return inventory


def compare_package_envelope(original, candidate):
    """Shared strict envelope check; this does not certify an edited target subtree."""
    if set(original.parts) != set(candidate.parts):
        raise Refusal('part_inventory_changed')
    if original.namespaces != candidate.namespaces:
        raise Refusal('namespace_declarations_changed')
    if original.document_metadata != candidate.document_metadata:
        raise Refusal('xml_document_metadata_changed')


def _same(left, right):
    return base.canonical(left) == base.canonical(right)


def _outside_target(original, candidate, anchor, expected):
    compare_package_envelope(original, candidate)
    part = anchor['partUri'][1:]
    actual = base.resolve(candidate.roots[part], anchor['path'])
    # No masking authority is granted to the candidate: independently constructed expected
    # target is checked in full before comparing every other node and part.
    if base.xml_tree(actual) != base.xml_tree(expected):
        raise Refusal('tracked_target_mismatch')
    for name in original.parts:
        if name == part:
            left, right = copy.deepcopy(original.roots[name]), copy.deepcopy(candidate.roots[name])
            for root in (left, right):
                node = base.resolve(root, anchor['path'])
                tail = node.tail
                node.clear()
                node.tag = '{urn:open-legal-workbench:tracked-proof:1}verified-target'
                node.tail = tail
            equal = base.xml_tree(left) == base.xml_tree(right)
        elif name in original.roots:
            equal = base.xml_tree(original.roots[name]) == base.xml_tree(candidate.roots[name])
        else:
            equal = original.parts[name] == candidate.parts[name]
        if not equal:
            raise Refusal('outside_target_changed')


def _source_request(original, request):
    if not isinstance(request, dict) or set(request) != {'operation', 'projection', 'anchor', 'start', 'end', 'replacement', 'author', 'receipt'}:
        raise Refusal('invalid_request')
    if request['operation'] not in ('tracked', 'accept', 'reject'):
        raise Refusal('invalid_request')
    inventory = require_editable(original, inspect_native(original))
    package = base.read_package(original)
    projection, anchor = request['projection'], request['anchor']
    if not isinstance(projection, dict) or not isinstance(anchor, dict):
        raise Refusal('invalid_request')
    node = base.verify_anchor(package, projection, anchor)
    if anchor['partUri'] != '/' + package.main:
        raise Refusal('unsupported_target')
    children = list(node)
    if children and children[0].tag == '{' + W + '}pPr':
        children = children[1:]
    if len(children) != 1 or children[0].tag != '{' + W + '}r':
        raise Refusal('unsupported_target')
    run = children[0]
    leaves = [child for child in run if child.tag != '{' + W + '}rPr']
    if (len(leaves) != 1 or leaves[0].tag != '{' + W + '}t' or
            len([child for child in run if child.tag == '{' + W + '}rPr']) > 1):
        raise Refusal('unsupported_target')
    leaf = leaves[0]
    space = '{http://www.w3.org/XML/1998/namespace}space'
    if (set(leaf.attrib) - {space} or leaf.get(space) not in (None, 'preserve') or
            (leaf.get(space) is None and ((leaf.text or '')[:1] in (' ', '\t', '\r', '\n') or
                                        (leaf.text or '')[-1:] in (' ', '\t', '\r', '\n')))):
        raise Refusal('unsupported_source_whitespace')
    # Bounded ordinary formatting vocabulary; never carry fields/revision/property changes
    # into the expected envelope merely because source hashes match.
    properties = {'pPr': {'pStyle', 'keepNext', 'keepLines', 'widowControl', 'spacing', 'ind', 'jc'},
                  'rPr': {'b', 'bCs', 'i', 'iCs', 'u', 'color', 'sz', 'szCs', 'rFonts', 'lang'}}
    for parent in node.iter():
        if parent.tag == '{' + W + '}t':
            continue
        if parent.text or any(child.tail for child in parent):
            raise Refusal('unsupported_target')
        name = base.qname(parent.tag)
        if name['localName'] in properties:
            seen = set()
            for child in parent:
                child_name = base.qname(child.tag)
                if (child_name['namespace'] != W or child_name['localName'] not in properties[name['localName']] or
                        child.tag in seen or len(child) or child.text):
                    raise Refusal('unsupported_target')
                seen.add(child.tag)
    text, replacement = leaf.text or '', request['replacement']
    start, end = request['start'], request['end']
    if type(start) is not int or type(end) is not int or not 0 <= start < end:
        raise Refusal('invalid_range')
    if not isinstance(replacement, str) or not replacement or len(replacement.encode('utf8')) > 16_384:
        raise Refusal('unsupported_replacement')
    if any(ord(c) < 32 or ord(c) == 127 or 0xD800 <= ord(c) <= 0xDFFF or ord(c) in (0xFFFE, 0xFFFF) for c in replacement):
        raise Refusal('unsupported_replacement')
    try:
        raw = text.encode('utf8')
        if end > len(raw):
            raise Refusal('invalid_range')
        prefix, selected, suffix = raw[:start].decode('utf8'), raw[start:end].decode('utf8'), raw[end:].decode('utf8')
    except UnicodeError:
        raise Refusal('invalid_text') from None
    if selected == replacement:
        raise Refusal('no_op_replacement')
    if sum(text.startswith(selected, index) for index in range(len(text))) != 1:
        raise Refusal('ambiguous_range')
    author = request['author']
    if not isinstance(author, str) or not author or len(author) > 256 or any(ord(c) < 32 for c in author):
        raise Refusal('invalid_revision_author')
    receipt = request['receipt']
    expected_source = {'inputVersionId': projection['inputVersionId'], 'inputSha256': package.input_sha256,
                       'projectionSha256': projection['projectionSha256'], 'sourceAnchorId': anchor['anchorId'],
                       'targetPath': anchor['path'], 'nodeSha256': anchor['nodeSha256'],
                       'fullTextSha256': anchor['textSha256'], 'sourceRangeUtf8': {'start': start, 'end': end},
                       'expectedTextSha256': base.digest(selected.encode('utf8')),
                       'replacementSha256': base.digest(replacement.encode('utf8'))}
    if (not isinstance(receipt, dict) or type(receipt.get('schemaVersion')) is not int or
            receipt['schemaVersion'] != 1 or not _same(receipt.get('source'), expected_source)):
        raise Refusal('receipt_source_mismatch')
    if not _same(receipt.get('sourceInventory'), inventory):
        raise Refusal('receipt_source_inventory_mismatch')
    return package, inventory, node, run, prefix, selected, suffix


def _native_key(carrier):
    return carrier['partUri'], carrier['kind'], carrier['nativeId']


def _registry_key(row):
    if not isinstance(row, dict) or row.get('family') not in ('content_insert', 'content_delete'):
        raise Refusal('receipt_registry_mismatch')
    kind = 'ins' if row['family'] == 'content_insert' else 'del'
    ids = row.get('constituentIds')
    if (not isinstance(ids, list) or len(ids) != 1 or not isinstance(ids[0], str) or
            row.get('constituentKeys') != ['kind=Content:' + W + ':' + kind + ':' + ids[0]] or
            row.get('type') != ('insert' if kind == 'ins' else 'delete') or row.get('resolutionStatus') != 'supported'):
        raise Refusal('receipt_registry_mismatch')
    return row.get('partUri'), kind, ids[0]


def _verify_registry(rows, carriers):
    if not isinstance(rows, list) or len(rows) != len(carriers):
        raise Refusal('receipt_registry_mismatch')
    native = {_native_key(c): c for c in carriers}
    if len(native) != len(carriers):
        raise Refusal('ambiguous_native_revision')
    seen, opaque = set(), set()
    for row in rows:
        key = _registry_key(row)
        identity = row.get('id')
        if (key not in native or key in seen or not isinstance(identity, str) or not identity or
                len(identity) > 256 or identity in opaque):
            raise Refusal('receipt_registry_mismatch')
        if any(row.get(field) != native[key][field] for field in ('author', 'date', 'text')):
            raise Refusal('receipt_registry_mismatch')
        seen.add(key)
        opaque.add(identity)


def _receipt_added(receipt, carriers, request, inherited, observed):
    batch = receipt.get('batch')
    if (not isinstance(batch, dict) or batch.get('mode') != 'atomic' or batch.get('status') != 'ok' or
            batch.get('success') is not True or batch.get('rolledBack') is not False or
            type(batch.get('baseVersion')) is not int or type(batch.get('resultVersion')) is not int or
            batch['baseVersion'] != 0 or batch['resultVersion'] != 1):
        raise Refusal('receipt_batch_mismatch')
    package_hash = batch.get('packageHash')
    warnings = batch.get('warnings')
    if (not isinstance(package_hash, str) or len(package_hash) != 64 or
            any(c not in '0123456789abcdef' for c in package_hash) or
            not isinstance(warnings, list) or any(warning != DATE_WARNING for warning in warnings) or
            not _same(batch.get('commentChanges'), {'added': [], 'removed': [], 'modified': []}) or
            not _same(batch.get('annotationChanges'), {'added': [], 'removed': [], 'modified': []})):
        raise Refusal('receipt_batch_mismatch')
    changes = batch.get('revisionChanges')
    if not isinstance(changes, dict) or changes.get('removed') != [] or changes.get('modified') != []:
        raise Refusal('receipt_batch_mismatch')
    added = changes.get('added')
    if not isinstance(added, list) or len(added) != 2:
        raise Refusal('receipt_added_mismatch')
    before_rows, after_rows = receipt.get('beforeRevisions'), receipt.get('afterRevisions')
    _verify_registry(before_rows, inherited)
    _verify_registry(after_rows, observed)
    before_keys = {_registry_key(row) for row in before_rows}
    actual_added = [row for row in after_rows if _registry_key(row) not in before_keys]
    preserved_rows = [row for row in after_rows if _registry_key(row) in before_keys]
    if not _same(actual_added, added) or not _same(preserved_rows, before_rows):
        raise Refusal('receipt_registry_delta_mismatch')
    mapped = {}
    for row in added:
        if not isinstance(row, dict) or row.get('family') not in ('content_insert', 'content_delete'):
            raise Refusal('receipt_added_mismatch')
        kind = 'ins' if row['family'] == 'content_insert' else 'del'
        ids = row.get('constituentIds')
        if (not isinstance(ids, list) or len(ids) != 1 or not isinstance(ids[0], str) or
                row.get('constituentKeys') != ['kind=Content:' + W + ':' + kind + ':' + ids[0]] or
                row.get('type') != ('insert' if kind == 'ins' else 'delete') or row.get('resolutionStatus') != 'supported'):
            raise Refusal('receipt_added_mismatch')
        matches = [c for c in carriers if _native_key(c) == (row.get('partUri'), kind, ids[0])]
        if len(matches) != 1 or kind in mapped:
            raise Refusal('receipt_added_mismatch')
        carrier = matches[0]
        if any(row.get(key) != carrier[key] for key in ('author', 'date', 'text')) or carrier['author'] != request['author']:
            raise Refusal('receipt_added_mismatch')
        # The execution clock is observed output. Validate its exact UTC representation,
        # then bind it to native XML/receipt; do not label it a trusted legal timestamp.
        date = carrier['date']
        try:
            parsed = datetime.strptime(date, '%Y-%m-%dT%H:%M:%SZ')
            if parsed.strftime('%Y-%m-%dT%H:%M:%SZ') != date:
                raise ValueError
        except (TypeError, ValueError):
            raise Refusal('unsupported_revision_date') from None
        mapped[kind] = carrier
    if mapped['ins']['date'] != mapped['del']['date']:
        raise Refusal('receipt_added_mismatch')
    return mapped


def validate_tracked(original: bytes, candidate: bytes, request, raw_tracked: bytes, tracked: bytes | None = None):
    """Independent single-run tracked replacement and batch-scoped accept/reject proof."""
    before, inherited, source_node, source_run, prefix, selected, suffix = _source_request(original, request)
    receipt = request['receipt']
    if receipt.get('rawCandidateSha256') != base.digest(raw_tracked):
        raise Refusal('receipt_raw_candidate_mismatch')
    tracked = candidate if request['operation'] == 'tracked' else tracked
    if not isinstance(tracked, bytes):
        raise Refusal('tracked_candidate_missing')
    observed, raw_inventory = inspect_native(tracked), inspect_native(raw_tracked)
    if not _same(observed['carriers'], raw_inventory['carriers']) or observed['protection'] != raw_inventory['protection']:
        raise Refusal('adapted_native_carriers_changed')
    if not _same(observed['tracking'], inherited['tracking']):
        raise Refusal('tracking_setting_changed')
    old_keys = {_native_key(c) for c in inherited['carriers']}
    if len(old_keys) != len(inherited['carriers']):
        raise Refusal('ambiguous_native_revision')
    current_keys = [_native_key(c) for c in observed['carriers']]
    if len(set(current_keys)) != len(current_keys):
        raise Refusal('ambiguous_native_revision')
    preserved = [c for c in observed['carriers'] if _native_key(c) in old_keys]
    if not _same(preserved, inherited['carriers']):
        raise Refusal('inherited_revision_changed')
    added = [c for c in observed['carriers'] if _native_key(c) not in old_keys]
    if len(added) != 2:
        raise Refusal('unexpected_revision_delta')
    mapped = _receipt_added(receipt, added, request, inherited['carriers'], observed['carriers'])
    if mapped['del']['text'] != selected or mapped['ins']['text'] != request['replacement']:
        raise Refusal('revision_text_mismatch')
    space = '{http://www.w3.org/XML/1998/namespace}space'
    def run(text, deleted=False):
        cloned = copy.deepcopy(source_run)
        leaf = next(n for n in cloned if n.tag == '{' + W + '}t')
        leaf.tag = '{' + W + '}' + ('delText' if deleted else 't')
        leaf.text = text
        leaf.set(space, 'preserve')
        return cloned
    def paragraph(operation):
        expected = copy.deepcopy(source_node)
        for child in list(expected):
            if child.tag != '{' + W + '}pPr':
                expected.remove(child)
        if prefix:
            expected.append(run(prefix))
        if operation == 'tracked':
            for kind, text in [('del', selected), ('ins', request['replacement'])]:
                carrier = mapped[kind]
                wrapper = ET.Element('{' + W + '}' + kind, {'{' + W + '}id': carrier['nativeId'],
                                     '{' + W + '}author': request['author'], '{' + W + '}date': carrier['date']})
                wrapper.append(run(text, deleted=kind == 'del'))
                expected.append(wrapper)
        else:
            expected.append(run(request['replacement'] if operation == 'accept' else selected))
        if suffix:
            expected.append(run(suffix))
        return expected
    tracked_package = base.read_package(tracked)
    _outside_target(before, tracked_package, request['anchor'], paragraph('tracked'))
    final_package = base.read_package(candidate)
    _outside_target(before, final_package, request['anchor'], paragraph(request['operation']))
    final_inventory = inspect_native(candidate)
    if request['operation'] != 'tracked' and not _same(final_inventory['carriers'], inherited['carriers']):
        raise Refusal('resolved_revision_inventory_mismatch')
    return {'schemaVersion': 1, 'validator': 'single-run-tracked-native-batch-v1', 'status': 'passed',
            'operation': request['operation'], 'inputSha256': before.input_sha256,
            'rawTrackedSha256': base.digest(raw_tracked), 'trackedSha256': base.digest(tracked),
            'candidateSha256': final_package.input_sha256,
            'inheritedCarrierCount': len(inherited['carriers']), 'newCarrierCount': len(added),
            'targetPartUri': request['anchor']['partUri'], 'targetSourceAnchorId': request['anchor']['anchorId'],
            'targetNodeSha256': base.node_digest(base.resolve(final_package.roots[request['anchor']['partUri'][1:]], request['anchor']['path'])),
            'trackingStatePreserved': True, 'inheritedNativeCarriersPreserved': True,
            'intraTargetFormattingVerified': True, 'dateAuthority': 'observed engine execution clock; not trusted legal timestamp',
            'wordCompatibilityVerified': False}


def main():
    parser = argparse.ArgumentParser(description='Inspect owned tracked DOCX controls independently')
    parser.add_argument('--input', type=Path)
    parser.add_argument('--original', type=Path)
    parser.add_argument('--candidate', type=Path)
    parser.add_argument('--raw-tracked', type=Path)
    parser.add_argument('--tracked', type=Path)
    parser.add_argument('--request', type=Path)
    args = parser.parse_args()
    try:
        def read(path):
            with path.open('rb') as stream:
                return stream.read(base.MAX_ARCHIVE + 1)
        if args.input is not None and not any((args.original, args.candidate, args.raw_tracked, args.tracked, args.request)):
            report = inspect_native(read(args.input))
        elif args.input is None and all((args.original, args.candidate, args.raw_tracked, args.request)):
            with args.request.open('rb') as stream:
                raw_request = stream.read(MAX_INVENTORY + 1)
            if len(raw_request) > MAX_INVENTORY:
                raise Refusal('input_limit')
            request = json.loads(raw_request)
            report = validate_tracked(read(args.original), read(args.candidate), request,
                                      read(args.raw_tracked), read(args.tracked) if args.tracked else None)
        else:
            raise Refusal('invalid_request')
    except Refusal as error:
        print(json.dumps({'schemaVersion': 1, 'status': 'refused', 'reason': str(error)}))
        return 2
    except (OSError, ValueError, TypeError, KeyError, AttributeError):
        print(json.dumps({'schemaVersion': 1, 'status': 'refused', 'reason': 'invalid_request'}))
        return 2
    print(json.dumps(report, ensure_ascii=True, separators=(',', ':')))
    return 0


if __name__ == '__main__':
    sys.exit(main())
