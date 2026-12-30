"""Independent saved-package controls. No engine import, repair, or identifier waiver."""
from __future__ import annotations

import argparse
import copy
import importlib.util
import json
from pathlib import Path
import sys


_OPC_PATH = Path(__file__).resolve().parent.parent / 'structural-proof' / 'opc.py'
_SPEC = importlib.util.spec_from_file_location('_saved_candidate_independent_opc', _OPC_PATH)
assert _SPEC is not None and _SPEC.loader is not None
opc = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = opc
_SPEC.loader.exec_module(opc)
Refusal = opc.Refusal
W = opc.W
XML_SPACE = '{http://www.w3.org/XML/1998/namespace}space'
PROFILE = 'literal-first-matched-run-exact-topology-v1'
SPACE_PRESERVE_PROFILE = 'literal-touched-leaf-space-preserve-v2'
PARAGRAPH_PROPERTIES = {'pStyle', 'keepNext', 'keepLines', 'widowControl', 'spacing', 'ind', 'jc'}
RUN_PROPERTIES = {'b', 'bCs', 'i', 'iCs', 'u', 'color', 'sz', 'szCs', 'rFonts', 'lang'}


def _same_inventory(original, candidate):
    if set(original.parts) != set(candidate.parts):
        raise Refusal('part_inventory_changed')
    if original.namespaces != candidate.namespaces:
        raise Refusal('namespace_declarations_changed')
    if original.document_metadata != candidate.document_metadata:
        raise Refusal('xml_document_metadata_changed')


def validate_noop(original: bytes, candidate: bytes):
    """Compare every package part, including all XML; no paragraph is exempted.

    ZIP timestamps/compression and XML lexical attribute order are not semantic package
    content. Parsed text/tails, attributes, comments, PIs, namespace declaration placement,
    document metadata and every binary byte are compared without normalization.
    """
    before, after = opc.read_package(original), opc.read_package(candidate)
    _same_inventory(before, after)
    for part in before.parts:
        if part in before.roots:
            equal = opc.xml_tree(before.roots[part]) == opc.xml_tree(after.roots[part])
        else:
            equal = before.parts[part] == after.parts[part]
        if not equal:
            raise Refusal('package_content_changed')
    return {'schemaVersion': 1, 'validator': 'whole-package-noop-v1', 'status': 'passed',
            'inputSha256': before.input_sha256, 'outputSha256': after.input_sha256,
            'partCount': len(before.parts), 'wholePackageCompared': True,
            'wordCompatibilityVerified': False}


def _plain_container(node):
    if (node.text or '').strip() or any((child.tail or '').strip() for child in node):
        raise Refusal('unsupported_target')


def _properties(node, allowed):
    _plain_container(node)
    names = set()
    for child in node:
        name = opc.qname(child.tag)
        if (name['namespace'] != W or name['localName'] not in allowed or
                child.tag in names or len(child) or child.text):
            raise Refusal('unsupported_target')
        names.add(child.tag)


def _text_leaves(node):
    """Narrow ordinary paragraph profile, with explicit leaf formatting vocabulary."""
    _plain_container(node)
    properties_seen = False
    runs_seen = False
    leaves = []
    for child in node:
        if child.tag == '{' + W + '}pPr':
            if properties_seen or runs_seen:
                raise Refusal('unsupported_target')
            properties_seen = True
            _properties(child, PARAGRAPH_PROPERTIES)
            continue
        if child.tag != '{' + W + '}r':
            raise Refusal('unsupported_target')
        runs_seen = True
        _plain_container(child)
        run_properties_seen = text_seen = False
        for leaf in child:
            if leaf.tag == '{' + W + '}rPr':
                if run_properties_seen or text_seen:
                    raise Refusal('unsupported_target')
                run_properties_seen = True
                _properties(leaf, RUN_PROPERTIES)
            elif leaf.tag == '{' + W + '}t':
                text_seen = True
                if (len(leaf) or set(leaf.attrib) - {XML_SPACE} or
                        leaf.get(XML_SPACE) not in (None, 'default', 'preserve')):
                    raise Refusal('unsupported_target')
                leaves.append(leaf)
            else:
                raise Refusal('unsupported_target')
    if not leaves:
        raise Refusal('unsupported_target')
    return leaves


def _literal_range(text, start, end, replacement):
    if type(start) is not int or type(end) is not int or not 0 <= start < end:
        raise Refusal('invalid_range')
    if not isinstance(replacement, str):
        raise Refusal('invalid_text')
    try:
        data = text.encode('utf8')
        replacement_bytes = replacement.encode('utf8')
        if end > len(data):
            raise Refusal('invalid_range')
        before, selected, after = data[:start].decode('utf8'), data[start:end].decode('utf8'), data[end:].decode('utf8')
    except UnicodeError:
        raise Refusal('invalid_text') from None
    if any(not (c in '\t\n\r' or 0x20 <= ord(c) <= 0xD7FF or
                    0xE000 <= ord(c) <= 0xFFFD or 0x10000 <= ord(c) <= 0x10FFFF)
           for c in replacement):
        raise Refusal('invalid_text')
    if len(replacement_bytes) > 65_536 or len((before + replacement + after).encode('utf8')) > 65_536:
        raise Refusal('block_text_limit')
    # Exact verified structural coordinates select this occurrence. A second identical
    # literal elsewhere in the paragraph is not a reason to search or retarget it.
    return before + replacement + after, selected


def validate_literal_edit(original: bytes, candidate: bytes, projection, anchor, start, end, replacement):
    """Verify one literal edit with exact run topology and first-matched-run formatting.

    Replacement text occupies the first intersected original w:t leaf. Other intersected
    leaves lose only selected bytes. Every original paragraph/run/text-leaf attribute,
    property, tail and leaf position stays exact, including empty retained leaves. A
    split/coalesced run or synthesized xml:space attribute is conservatively refused.
    This profile therefore does not claim to accept every semantically valid Word edit.
    """
    return _validate_literal_edit(original, candidate, projection, anchor, start, end, replacement,
                                  preserve_touched_space=False)


def validate_literal_edit_space_preserve(original: bytes, candidate: bytes, projection, anchor, start, end, replacement):
    """V2 requires xml:space=preserve on precisely the intersected original text leaves.

    The original affected leaf must already preserve edge whitespace, or have neither an
    explicit default policy nor leading/trailing XML whitespace. Unknown source whitespace
    semantics are refused. All untouched leaves, attributes and exact topology retain v1's
    strict comparison. This is a declared expected transformation, not an ignored attribute.
    """
    return _validate_literal_edit(original, candidate, projection, anchor, start, end, replacement,
                                  preserve_touched_space=True)


def _validate_literal_edit(original, candidate, projection, anchor, start, end, replacement, *, preserve_touched_space):
    if not isinstance(projection, dict) or not isinstance(anchor, dict):
        raise Refusal('invalid_request')
    before = opc.read_package(original)
    node = opc.verify_anchor(before, projection, anchor)
    expected_text, selected = _literal_range(opc.paragraph_text(node), start, end, replacement)
    if selected == replacement:
        raise Refusal('no_op_replacement')
    expected_node = copy.deepcopy(node)
    leaves = _text_leaves(expected_node)
    offset = 0
    inserted = False
    for leaf in leaves:
        value = (leaf.text or '').encode('utf8')
        finish = offset + len(value)
        if start < finish and end > offset:
            if preserve_touched_space:
                policy = leaf.get(XML_SPACE)
                source_text = leaf.text or ''
                if policy == 'default' or (policy is None and
                        (source_text[:1] in (' ', '\t', '\r', '\n') or source_text[-1:] in (' ', '\t', '\r', '\n'))):
                    raise Refusal('unsupported_source_whitespace')
                leaf.set(XML_SPACE, 'preserve')
            local_start, local_end = max(0, start - offset), min(len(value), end - offset)
            leaf.text = (value[:local_start].decode('utf8') +
                         (replacement if not inserted else '') + value[local_end:].decode('utf8'))
            inserted = True
        offset = finish
    if not inserted:
        raise Refusal('invalid_range')
    # Existing independent validator enforces protection refusal, exact source binding,
    # all part inventories/settings/relationships and every outside-target XML node.
    result = opc.validate_delta(original, candidate, projection, anchor, expected_text)
    after = opc.read_package(candidate)
    actual_node = opc.resolve(after.roots[anchor['partUri'][1:]], anchor['path'])
    _text_leaves(actual_node)
    if opc.xml_tree(expected_node) != opc.xml_tree(actual_node):
        raise Refusal('intra_target_changed')
    profile = SPACE_PRESERVE_PROFILE if preserve_touched_space else PROFILE
    formatting_policy = 'replacement-inherits-first-matched-run; exact original run and text-leaf topology'
    scope = 'one literal edit in an ordinary paragraph; exact package delta and unchanged run structure; not Word compatibility'
    if preserve_touched_space:
        formatting_policy += '; xml:space=preserve required on precisely touched text leaves'
        scope += '; explicit touched-leaf whitespace policy with ambiguous original whitespace refused'
    return {**result, 'validator': profile, 'intraTargetFormattingVerified': True,
            'formattingPolicy': formatting_policy,
            'startUtf8': start, 'endUtf8': end,
            'replacementSha256': opc.digest(replacement.encode('utf8')),
            'scope': scope}


def _read_bounded(path, limit):
    with path.open('rb') as source:
        value = source.read(limit + 1)
    if len(value) > limit:
        raise Refusal('input_limit')
    return value


def main():
    parser = argparse.ArgumentParser(description='Independent synthetic saved-candidate validator')
    parser.add_argument('--original', type=Path, required=True)
    parser.add_argument('--candidate', type=Path, required=True)
    parser.add_argument('--request', type=Path, required=True)
    args = parser.parse_args()
    try:
        request = json.loads(_read_bounded(args.request, 1024 * 1024))
        if not isinstance(request, dict):
            raise Refusal('invalid_request')
        original = _read_bounded(args.original, opc.MAX_ARCHIVE)
        candidate = _read_bounded(args.candidate, opc.MAX_ARCHIVE)
        if request == {'operation': 'noop'}:
            report = validate_noop(original, candidate)
        elif (set(request) == {'operation', 'projection', 'anchor', 'start', 'end', 'replacement'} and
              request['operation'] in ('literal-edit', 'literal-edit-space-preserve')):
            operation = validate_literal_edit if request['operation'] == 'literal-edit' else validate_literal_edit_space_preserve
            report = operation(original, candidate, request['projection'], request['anchor'],
                               request['start'], request['end'], request['replacement'])
        else:
            raise Refusal('invalid_request')
    except Refusal as error:
        print(json.dumps({'schemaVersion': 1, 'status': 'refused', 'reason': str(error)}))
        return 2
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError):
        print(json.dumps({'schemaVersion': 1, 'status': 'refused', 'reason': 'invalid_request'}))
        return 2
    print(json.dumps(report, ensure_ascii=True, separators=(',', ':')))
    return 0


if __name__ == '__main__':
    sys.exit(main())
