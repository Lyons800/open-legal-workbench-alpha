#!/usr/bin/env python3
"""Read-only, bounded proposal-target provenance. No edits, engine imports or quote search."""
from __future__ import annotations

import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile

_SPEC = importlib.util.spec_from_file_location('_workbench_source_extractor', Path(__file__).with_name('extract.py'))
assert _SPEC and _SPEC.loader
extract = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(extract)
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
XML_SPACE = '{http://www.w3.org/XML/1998/namespace}space'
REL = 'http://schemas.openxmlformats.org/package/2006/relationships'
OFFICE_DOCUMENT_TYPES = {
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument',
    'http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument',
}
PROFILE = {'name': 'stdlib-main-single-run-v1', 'nodeFingerprint': 'expanded-qname-tree-v1',
           'offsetUnit': 'utf8-byte', 'pathUnit': 'expanded-qname-sibling-index-one-based',
           'schemaVersion': 1, 'textView': 'stdlib-text-1.0.0'}


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf8')


def digest(data):
    return hashlib.sha256(data).hexdigest()


def qname(tag):
    if not isinstance(tag, str):
        return {'namespace': '', 'localName': '#comment' if tag is ET.Comment else '#pi'}
    if tag.startswith('{'):
        namespace, local = tag[1:].split('}', 1)
        return {'namespace': namespace, 'localName': local}
    return {'namespace': '', 'localName': tag}


def tree(node):
    return [qname(node.tag), sorted(node.attrib.items()), node.text or '',
            [[tree(child), child.tail or ''] for child in node]]


def paths(root):
    def walk(node, path):
        yield node, path
        counts = {}
        for child in node:
            counts[child.tag] = counts.get(child.tag, 0) + 1
            name = qname(child.tag)
            yield from walk(child, path + [{'namespaceUri': name['namespace'],
                'localName': name['localName'], 'sameNameIndex': counts[child.tag]}])
    name = qname(root.tag)
    yield from walk(root, [{'namespaceUri': name['namespace'], 'localName': name['localName'], 'sameNameIndex': 1}])


def resolve(root, path):
    node = root
    for step in path[1:]:
        tag = '{' + step['namespaceUri'] + '}' + step['localName']
        matches = [child for child in node if child.tag == tag]
        node = matches[step['sameNameIndex'] - 1]
    return node


def ordinary(node):
    # First profile intentionally narrower than general WordprocessingML or the engine API.
    if node.tag != '{' + W + '}p' or node.attrib or node.text or len(node) != 1:
        return False
    run = node[0]
    if run.tag != '{' + W + '}r' or run.attrib or run.text or len(run) != 1 or run.tail:
        return False
    leaf = run[0]
    if (leaf.tag != '{' + W + '}t' or len(leaf) or set(leaf.attrib) - {XML_SPACE} or
            leaf.get(XML_SPACE) not in (None, 'preserve') or leaf.tail):
        return False
    text = leaf.text or ''
    if len(text.encode('utf8')) > 65_536 or any(ord(c) < 32 or ord(c) == 127 for c in text):
        return False
    if leaf.get(XML_SPACE) is None and (text.startswith(' ') or text.endswith(' ')):
        return False
    return True


def supported_main_part(archive):
    # The legacy text extractor intentionally reads a fixed part. The new location claim must
    # additionally establish that this is the package's uniquely declared main document.
    if '_rels/.rels' not in archive.namelist():
        return False
    root = extract.parse_xml(archive.read('_rels/.rels'))
    if root.tag != '{' + REL + '}Relationships':
        return False
    relationships = list(root)
    if any(node.tag != '{' + REL + '}Relationship' or not node.get('Id') for node in relationships):
        return False
    if len({node.get('Id') for node in relationships}) != len(relationships):
        return False
    main = [node for node in relationships if node.get('Type') in OFFICE_DOCUMENT_TYPES]
    if (len(main) != 1 or main[0].get('TargetMode') not in (None, 'Internal') or
            main[0].get('Target') not in ('word/document.xml', '/word/document.xml')):
        return False
    types = extract.parse_xml(archive.read('[Content_Types].xml'))
    overrides = [node for node in types if node.tag == '{' + extract.CONTENT_TYPES_NAMESPACE + '}Override'
                 and (node.get('PartName') or '').lower() == '/word/document.xml']
    return (len(overrides) == 1 and overrides[0].get('PartName') == '/word/document.xml' and
            overrides[0].get('ContentType') == extract.MAIN_CONTENT_TYPE)


def inspect_binding(data, start, end):
    if type(start) is not int or type(end) is not int or not 0 <= start < end <= extract.MAX_TEXT_BYTES:
        raise extract.ExtractionError('INVALID_BINDING_RANGE')
    # Reproduce the unchanged complete extraction first, with its archive/XML safety checks.
    reproduction = extract.extract_document(data, extract.DOCX_MEDIA_TYPE)
    normalized = reproduction['normalizedText'].encode('utf8')
    if end > len(normalized):
        raise extract.ExtractionError('INVALID_BINDING_RANGE')
    try:
        normalized[:start].decode('utf8')
        normalized[start:end].decode('utf8')
        normalized[end:].decode('utf8')
    except UnicodeError:
        raise extract.ExtractionError('INVALID_BINDING_RANGE') from None
    with ZipFile(io.BytesIO(data)) as archive:
        supported_main = supported_main_part(archive)
        document_bytes = archive.read('word/document.xml')
        document = extract.parse_xml(document_bytes)
        # A separate retained-node view supplies target fingerprints, including comments/PIs.
        # XML safety was established above; ET cannot fetch external resources and DTDs refused.
        preserved = ET.fromstring(document_bytes, parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True, insert_pis=True)))
        protection = False
        for entry in archive.infolist():
            if entry.filename.endswith(('.xml', '.rels')):
                root = extract.parse_xml(archive.read(entry))
                if any(extract.word_name(node) == 'documentProtection' for node in root.iter()):
                    protection = True
    body = next(node for node in document if extract.word_name(node) == 'body')
    path_by_node = {id(node): path for node, path in paths(document)}
    pieces = []
    def emit(container, direct=False):
        for child in extract.alternate_children(container):
            name = extract.word_name(child)
            if name in ('del', 'moveFrom'):
                continue
            if name == 'p':
                pieces.append((extract.paragraph_text(child), path_by_node[id(child)] if direct else None))
            elif name == 'tbl':
                for row in child:
                    if extract.word_name(row) == 'tr':
                        text = '\t'.join('\n'.join(extract.block_text(cell)) for cell in row if extract.word_name(cell) == 'tc')
                        pieces.append((text, None))
            else:
                emit(child)
    emit(body, True)
    if '\n'.join(text for text, _path in pieces) != reproduction['normalizedText']:
        raise extract.ExtractionError('BINDING_REPRODUCTION_FAILED')
    selection = {'status': 'unsupported', 'reason': 'generated_boundary'}
    offset = 0
    for text, path in pieces:
        encoded = text.encode('utf8')
        finish = offset + len(encoded)
        if offset <= start < end <= finish:
            selection = {'status': 'unsupported', 'reason': 'unsupported_target'}
            if path is not None and len(path) == 3 and path[0]['namespaceUri'] == W:
                node = resolve(preserved, path)
                if ordinary(node):
                    selection = {'status': 'resolved', 'paragraphText': text, 'target': {
                        'partUri': '/word/document.xml', 'path': path,
                        'paragraphStartByte': offset, 'paragraphEndByte': finish,
                        'startByte': start - offset, 'endByte': end - offset,
                        'paragraphTextSha256': digest(encoded), 'nodeSha256': digest(canonical(tree(node))),
                    }}
            break
        offset = finish + 1  # The exact newline emitted between blocks has no paragraph authority.
    if not supported_main:
        selection = {'status': 'unsupported', 'reason': 'unsupported_target'}
    if protection:
        selection = {'status': 'unsupported', 'reason': 'protected_document'}
    return {'schemaVersion': 1, 'profileId': PROFILE['name'], 'profileSha256': digest(canonical(PROFILE)),
            'inputSha256': digest(data), 'extraction': reproduction, 'selection': selection}


def main():
    try:
        extract.configure_limits()
        if len(sys.argv) != 3 or any(not value.isascii() or not value.isdecimal() or len(value) > 10 for value in sys.argv[1:]):
            raise extract.ExtractionError('INVALID_BINDING_RANGE')
        data = sys.stdin.buffer.read(extract.MAX_INPUT_BYTES + 1)
        result = inspect_binding(data, int(sys.argv[1]), int(sys.argv[2]))
        sys.stdout.write(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n')
        return 0
    except extract.ExtractionError as error:
        sys.stderr.write(json.dumps({'error': str(error)}) + '\n')
    except (MemoryError, RecursionError):
        sys.stderr.write('{"error":"RESOURCE_LIMIT"}\n')
    except Exception:
        sys.stderr.write('{"error":"BINDING_INSPECTION_FAILED"}\n')
    return 1


if __name__ == '__main__':
    sys.exit(main())
