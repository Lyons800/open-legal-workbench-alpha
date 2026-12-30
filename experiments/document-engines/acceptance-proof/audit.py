"""Independent owned-fixture audit; no engine import, repair, or native Word claim."""
from __future__ import annotations

import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[3]
_SPEC = importlib.util.spec_from_file_location('_acceptance_extractor', ROOT / 'services/documents/extract.py')
assert _SPEC and _SPEC.loader
extract = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(extract)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf8')


def tree(node):
    name = node.tag if isinstance(node.tag, str) else '#comment' if node.tag is ET.Comment else '#pi'
    return [name, sorted(node.attrib.items()), node.text or '', [[tree(child), child.tail or ''] for child in node]]


def parsed(data):
    # The unchanged bounded extractor rejects DTDs and resource/ZIP violations first.
    extract.parse_xml(data)
    return ET.fromstring(data, parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True, insert_pis=True)))


def require(value, reason):
    if not value:
        raise ValueError(reason)


def audit_pair(original, final, binding):
    require(digest(original) == binding['source']['originalSha256'], 'original_identity')
    require(len(original) == binding['source']['originalByteLength'], 'original_length')
    require(digest(final) == binding['finalSha256'], 'final_identity')
    require(len(final) == binding['finalByteLength'], 'final_length')
    source = binding['source']
    before = extract.extract_document(original, extract.DOCX_MEDIA_TYPE)
    after = extract.extract_document(final, extract.DOCX_MEDIA_TYPE)
    before_text = before['normalizedText'].encode('utf8')
    require(digest(before_text) == source['extraction']['normalizedTextSha256'], 'extraction_identity')
    require(before['warnings'] == source['extraction']['warnings'], 'original_warning_identity')
    selection = source['selection']
    start, end = selection['startByte'], selection['endByte']
    require(type(start) is int and type(end) is int and 0 <= start < end <= len(before_text), 'selection_range')
    before_text[:start].decode('utf8', errors='strict')
    selected = before_text[start:end]
    selected.decode('utf8', errors='strict')
    before_text[end:].decode('utf8', errors='strict')
    require(selected.decode('utf8') == binding['selectedText'], 'selection_text')
    require(digest(selected) == selection['selectedTextSha256'], 'selection_identity')
    replacement = binding['replacement'].encode('utf8')
    require(digest(replacement) == source['replacementSha256'], 'replacement_identity')
    expected = before_text[:start] + replacement + before_text[end:]
    require(digest(expected) == source['expectedTextSha256'], 'expected_identity')
    require(after['normalizedText'].encode('utf8') == expected, 'whole_text_difference')
    require(after['warnings'] == before['warnings'], 'extraction_warnings_changed')
    rows = []
    with ZipFile(io.BytesIO(original)) as left, ZipFile(io.BytesIO(final)) as right:
        require(set(left.namelist()) == set(right.namelist()), 'package_members_changed')
        for name in sorted(left.namelist()):
            original_part, final_part = left.read(name), right.read(name)
            xml = name.endswith(('.xml', '.rels'))
            same_semantics = tree(parsed(original_part)) == tree(parsed(final_part)) if xml else None
            if xml and name != 'word/document.xml':
                require(same_semantics, 'untouched_xml_changed')
            if not xml:
                require(original_part == final_part, 'binary_part_changed')
            rows.append({'partUri': '/' + name, 'originalSha256': digest(original_part),
                         'finalSha256': digest(final_part), 'byteIdentical': original_part == final_part,
                         'xmlStructureIdentical': same_semantics})
    return {'schemaVersion': 1, 'audit': 'owned-whole-text-and-untouched-parts-v1', 'status': 'passed',
            'operationSha256': binding['operationSha256'], 'originalSha256': digest(original),
            'finalSha256': digest(final), 'expectedTextSha256': digest(expected),
            'observedTextSha256': digest(after['normalizedText'].encode('utf8')),
            'warnings': after['warnings'], 'partCount': len(rows), 'parts': rows,
            'wholeNormalizedTextCompared': True, 'untouchedXmlStructureCompared': True,
            'binaryPartsByteCompared': True, 'targetFormattingAuthority': 'existing-confined-whole-package-v2-validator',
            'wordCompatibilityVerified': False, 'artifactApproved': False}


def main():
    require(len(sys.argv) == 4, 'usage')
    extract.configure_limits()
    binding = json.loads(Path(sys.argv[3]).read_bytes())
    original, final = Path(sys.argv[1]).read_bytes(), Path(sys.argv[2]).read_bytes()
    require(len(original) <= 5 * 1024 * 1024 and len(final) <= 512 * 1024, 'input_limit')
    output = canonical(audit_pair(original, final, binding)) + b'\n'
    require(len(output) <= 1024 * 1024, 'output_limit')
    sys.stdout.buffer.write(output)


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # Owned fixture details, source text, paths and parser traces stay out of diagnostics.
        sys.stderr.write('DOCX_ACCEPTANCE_AUDIT_REFUSED\n')
        raise SystemExit(1) from None
