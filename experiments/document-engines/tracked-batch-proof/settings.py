"""Explicit byte transform for the observed bare trackRevisions setting; not a waiver."""
from __future__ import annotations

import argparse
import copy
import importlib.util
import io
import json
from pathlib import Path
import sys
from xml.parsers import expat
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

_PATH = Path(__file__).resolve().parent.parent / 'structural-proof' / 'opc.py'
_SPEC = importlib.util.spec_from_file_location('_tracking_settings_base_opc', _PATH)
assert _SPEC and _SPEC.loader
base = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = base
_SPEC.loader.exec_module(base)
Refusal = base.Refusal
W = base.W
TRACK = '{' + W + '}trackRevisions'
PART = 'word/settings.xml'


def _tag_end(data, start):
    quote = None
    for index in range(start, min(len(data), start + 4096)):
        value = data[index]
        if quote is not None:
            if value == quote:
                quote = None
        elif value in (34, 39):
            quote = value
        elif value == 62:
            return index + 1
    raise Refusal('tracking_setting_profile_unsupported')


def _span(data):
    """Locate one root-child element using parser byte positions, never a text search."""
    parser = expat.ParserCreate(namespace_separator='}')
    depth = 0
    spans = []
    opened = None

    def start(name, _attributes):
        nonlocal depth, opened
        depth += 1
        if depth == 2 and name == W + '}trackRevisions':
            if spans or opened is not None:
                raise Refusal('tracking_setting_profile_unsupported')
            begin = parser.CurrentByteIndex
            end = _tag_end(data, begin)
            opened = (begin, end if data[end - 2:end] == b'/>' else None)

    def end(name):
        nonlocal depth, opened
        if depth == 2 and name == W + '}trackRevisions':
            if opened is None:
                raise Refusal('tracking_setting_profile_unsupported')
            begin, finish = opened
            spans.append((begin, finish if finish is not None else _tag_end(data, parser.CurrentByteIndex)))
            opened = None
        depth -= 1

    def forbidden(*_args):
        raise Refusal('tracking_setting_profile_unsupported')

    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.StartDoctypeDeclHandler = forbidden
    parser.EntityDeclHandler = forbidden
    parser.ExternalEntityRefHandler = forbidden
    try:
        parser.Parse(data, True)
    except expat.ExpatError:
        raise Refusal('tracking_setting_profile_unsupported') from None
    return spans[0] if len(spans) == 1 else None


def _utf8_settings(package):
    data = package.parts[PART]
    declarations = [row for row in package.document_metadata[PART] if row[0] == 'declaration']
    if (data.startswith((b'\xef\xbb\xbf', b'\xff\xfe', b'\xfe\xff')) or b'\x00' in data or
            len(declarations) != 1 or declarations[0][1] != '1.0' or
            declarations[0][2] not in ('UTF-8', 'utf-8')):
        raise Refusal('tracking_setting_profile_unsupported')
    try:
        data.decode('utf8')
    except UnicodeError:
        raise Refusal('tracking_setting_profile_unsupported') from None


def _node(root):
    if root.tag != '{' + W + '}settings':
        raise Refusal('tracking_setting_profile_unsupported')
    nodes = [node for node in root.iter(TRACK)]
    if len(nodes) > 1 or (nodes and nodes[0] not in list(root)):
        raise Refusal('tracking_setting_profile_unsupported')
    node = nodes[0] if nodes else None
    if node is not None and (len(node) or node.text or set(node.attrib) - {'{' + W + '}val'} or
                             node.get('{' + W + '}val') not in (None, 'true', 'false', 'on', 'off', '1', '0')):
        raise Refusal('tracking_setting_profile_unsupported')
    return node


def _without(root):
    value = copy.deepcopy(root)
    node = _node(value)
    if node is not None:
        value.remove(node)
    return base.xml_tree(value)


def _linked_settings(package):
    if package.main != 'word/document.xml' or PART not in package.roots:
        raise Refusal('tracking_setting_profile_unsupported')
    rels = package.roots.get('word/_rels/document.xml.rels')
    matches = [] if rels is None else [node for node in rels if node.get('Type') == base.R + '/settings']
    if len(matches) != 1 or matches[0].get('Target') != 'settings.xml' or matches[0].get('TargetMode') is not None:
        raise Refusal('tracking_setting_profile_unsupported')


def restore_tracking_setting(original: bytes, candidate: bytes):
    """Restore only the source tracking subtree/absence, after declaration correction.

    Candidate must contain the engine's observed bare enabled setting. All settings XML
    outside that exact element must equal the original. Other package payloads are never
    repaired and remain subject to the independent operation validator.
    """
    before, after = base.read_package(original), base.read_package(candidate)
    for package in (before, after):
        _linked_settings(package)
        _utf8_settings(package)
        if any(node.tag == '{' + W + '}documentProtection' for root in package.roots.values() for node in root.iter()):
            raise Refusal('protected_document_unsupported')
    if set(before.parts) != set(after.parts):
        raise Refusal('part_inventory_changed')
    if before.namespaces != after.namespaces:
        raise Refusal('namespace_declarations_changed')
    if before.document_metadata != after.document_metadata:
        raise Refusal('xml_document_metadata_changed')
    old_root, new_root = before.roots[PART], after.roots[PART]
    old, new = _node(old_root), _node(new_root)
    if new is None or new.attrib or new.text or len(new):
        raise Refusal('unexpected_tracking_setting')
    if (old is None and new.tail) or (old is not None and old.tail != new.tail):
        raise Refusal('outside_tracking_setting_changed')
    if _without(old_root) != _without(new_root):
        raise Refusal('outside_tracking_setting_changed')
    original_span = _span(before.parts[PART])
    candidate_span = _span(after.parts[PART])
    if candidate_span is None or (old is None) != (original_span is None):
        raise Refusal('tracking_setting_profile_unsupported')
    replacement = b'' if original_span is None else before.parts[PART][original_span[0]:original_span[1]]
    start, end = candidate_span
    payload = after.parts[PART][:start] + replacement + after.parts[PART][end:]
    parts = {**after.parts, PART: payload}
    if payload == after.parts[PART]:
        derived = candidate
    else:
        output = io.BytesIO()
        with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
            for name, value in sorted(parts.items()):
                entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
                entry.compress_type = ZIP_DEFLATED
                archive.writestr(entry, value)
        derived = output.getvalue()
    verified = base.read_package(derived)
    if (verified.parts != parts or verified.namespaces != before.namespaces or
            verified.document_metadata != before.document_metadata or
            base.xml_tree(verified.roots[PART]) != base.xml_tree(old_root)):
        raise Refusal('tracking_setting_restore_failed')
    return derived, {'schemaVersion': 1, 'adapter': 'exact-track-revisions-restoration-v1',
                     'status': 'derived', 'originalSha256': before.input_sha256,
                     'candidateSha256': after.input_sha256, 'derivedCandidateSha256': base.digest(derived),
                     'settingsPartUri': '/' + PART, 'originalSettingsSha256': base.digest(before.parts[PART]),
                     'candidateSettingsSha256': base.digest(after.parts[PART]), 'derivedSettingsSha256': base.digest(payload),
                     'sourceTrackingPresent': old is not None, 'restoredSubtreeByteLength': len(replacement),
                     'otherPartPayloadsChanged': False, 'substantiveValidationPerformed': False}


def _read(path):
    with path.open('rb') as stream:
        value = stream.read(base.MAX_ARCHIVE + 1)
    if len(value) > base.MAX_ARCHIVE:
        raise Refusal('archive_limit')
    return value


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--original', type=Path, required=True)
    parser.add_argument('--candidate', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    try:
        if args.output.resolve() in (args.original.resolve(), args.candidate.resolve()):
            raise Refusal('output_must_be_separate')
        derived, receipt = restore_tracking_setting(_read(args.original), _read(args.candidate))
        with args.output.open('xb') as output:
            output.write(derived)
    except (Refusal, OSError, ValueError, KeyError, TypeError, AttributeError):
        print(json.dumps({'schemaVersion': 1, 'status': 'refused', 'reason': 'tracking_setting_restore_refused'}))
        return 2
    print(json.dumps(receipt, separators=(',', ':')))
    return 0


if __name__ == '__main__':
    sys.exit(main())
