"""Independent bounded OPC/OOXML proof tools. No candidate-engine import or source repair."""
from __future__ import annotations

import copy
import hashlib
import io
import json
import posixpath
import uuid
import zipfile
from dataclasses import dataclass
from xml.etree import ElementTree as ET
from xml.parsers import expat

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
P = 'http://schemas.openxmlformats.org/package/2006/relationships'
C = 'http://schemas.openxmlformats.org/package/2006/content-types'
PROFILE = {'schemaVersion': 1, 'name': 'exact-ooxml-paragraph-v1', 'textView': 'final-visible-v1',
           'pathUnit': 'expanded-qname-sibling-index-one-based', 'offsetUnit': 'utf8-byte-in-block'}
MAX_ARCHIVE = 8 * 1024 * 1024
MAX_PART = 8 * 1024 * 1024
MAX_TOTAL = 32 * 1024 * 1024
MAX_NODES = 100_000
STORIES = {'document', 'hdr', 'ftr', 'footnotes', 'endnotes'}
ANCESTORS = STORIES | {'body', 'footnote', 'endnote', 'tbl', 'tr', 'tc'}


class Refusal(ValueError):
    """Fixed diagnostic code, without source text, raw XML or filesystem paths."""


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def canonical(value: object) -> bytes:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf8')


def parse_xml(data: bytes, declarations=None, metadata=None) -> ET.Element:
    builder = ET.TreeBuilder(insert_comments=True, insert_pis=True)
    parser = expat.ParserCreate(namespace_separator='}')
    depth = count = 0
    root_started = False
    def expanded(name):
        return '{' + name if '}' in name else name
    def start(name, attributes):
        nonlocal depth, count, root_started
        root_started = True
        depth += 1
        count += 1
        if depth > 128 or count > MAX_NODES or len(attributes) > 128:
            raise Refusal('xml_complexity_limit')
        builder.start(expanded(name), {expanded(k): v for k, v in attributes.items()})
    def end(name):
        nonlocal depth
        builder.end(expanded(name))
        depth -= 1
    def forbidden(*_args):
        raise Refusal('unsafe_xml')
    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.CharacterDataHandler = builder.data
    def comment(value):
        nonlocal count
        count += 1
        if count > MAX_NODES:
            raise Refusal('xml_complexity_limit')
        if depth == 0 and metadata is not None:
            metadata.append(('comment', 'before' if not root_started else 'after', value))
        builder.comment(value)
    def instruction(target, value):
        nonlocal count
        count += 1
        if count > MAX_NODES:
            raise Refusal('xml_complexity_limit')
        if depth == 0 and metadata is not None:
            metadata.append(('instruction', 'before' if not root_started else 'after', target, value))
        builder.pi(target, value)
    parser.CommentHandler = comment
    parser.ProcessingInstructionHandler = instruction
    parser.StartDoctypeDeclHandler = forbidden
    parser.EntityDeclHandler = forbidden
    parser.ExternalEntityRefHandler = forbidden
    if declarations is not None:
        parser.StartNamespaceDeclHandler = lambda prefix, uri: declarations.append((count, prefix or '', uri))
    if metadata is not None:
        parser.XmlDeclHandler = lambda version, encoding, standalone: metadata.append(('declaration', version, encoding, standalone))
    try:
        parser.Parse(data, True)
        return builder.close()
    except (expat.ExpatError, ET.ParseError, UnicodeError):
        raise Refusal('invalid_xml') from None


def qname(tag):
    if not isinstance(tag, str):
        return {'namespace': '', 'localName': '#comment' if tag is ET.Comment else '#pi'}
    if tag.startswith('{'):
        namespace, local = tag[1:].split('}', 1)
        return {'namespace': namespace, 'localName': local}
    return {'namespace': '', 'localName': tag}


def xml_tree(node: ET.Element):
    # Generic package XML may give whitespace meaning. Preserve all parsed text/tails,
    # attributes, comments and PIs; there is no indentation or engine-ID waiver.
    return [qname(node.tag), sorted(node.attrib.items()), node.text or '',
            [[xml_tree(child), child.tail or ''] for child in node]]


def node_digest(node: ET.Element) -> str:
    return digest(canonical(xml_tree(node)))


def safe_name(name: str) -> bool:
    return (bool(name) and not name.startswith('/') and '\\' not in name and
            not any(ch in name for ch in ':?#%') and
            not any(ord(ch) < 32 or ord(ch) == 127 for ch in name) and
            all(part not in ('', '.', '..') for part in name.split('/')))


@dataclass
class Package:
    input_sha256: str
    parts: dict[str, bytes]
    roots: dict[str, ET.Element]
    main: str
    namespaces: dict[str, list]
    story_parts: set[str]
    document_metadata: dict[str, list]


def read_package(data: bytes) -> Package:
    if not isinstance(data, bytes) or not data or len(data) > MAX_ARCHIVE:
        raise Refusal('archive_limit')
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            entries = archive.infolist()
            if len(entries) > 256:
                raise Refusal('archive_limit')
            parts = {}
            total = 0
            for entry in entries:
                name = entry.orig_filename
                total += entry.file_size
                if (name != entry.filename or not safe_name(name) or name in parts or
                    entry.is_dir() or entry.flag_bits & 1 or
                    entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) or
                    entry.file_size > MAX_PART or total > MAX_TOTAL or
                    entry.file_size > max(1, entry.compress_size) * 300 or
                    (entry.external_attr >> 16) & 0o170000 == 0o120000):
                    raise Refusal('unsafe_archive')
                with archive.open(entry) as source:
                    value = source.read(MAX_PART + 1)
                if len(value) != entry.file_size or len(value) > MAX_PART:
                    raise Refusal('archive_limit')
                parts[name] = value
    except (zipfile.BadZipFile, RuntimeError, OSError, NotImplementedError):
        raise Refusal('invalid_archive') from None
    roots, namespaces, metadata = {}, {}, {}
    for name, value in parts.items():
        if name.endswith(('.xml', '.rels')):
            namespaces[name] = []
            metadata[name] = []
            roots[name] = parse_xml(value, namespaces[name], metadata[name])
            namespaces[name].sort()
    types = roots.get('[Content_Types].xml')
    if types is None or types.tag != '{' + C + '}Types':
        raise Refusal('invalid_content_types')
    defaults, overrides = {}, {}
    for element in types:
        if element.tag == '{' + C + '}Default':
            key = element.get('Extension', '')
            if not key or key in defaults or not element.get('ContentType'):
                raise Refusal('invalid_content_types')
            defaults[key] = element.get('ContentType')
        elif element.tag == '{' + C + '}Override':
            key = element.get('PartName', '')
            if not key.startswith('/') or not safe_name(key[1:]) or key in overrides or key[1:] not in parts or not element.get('ContentType'):
                raise Refusal('invalid_content_types')
            overrides[key] = element.get('ContentType')
        else:
            raise Refusal('invalid_content_types')
    for name in parts:
        if name != '[Content_Types].xml' and '/' + name not in overrides and name.rsplit('.', 1)[-1] not in defaults:
            raise Refusal('missing_content_type')
    main, links = None, []
    for name, root in roots.items():
        if not name.endswith('.rels'):
            continue
        if root.tag != '{' + P + '}Relationships':
            raise Refusal('invalid_relationships')
        if name == '_rels/.rels':
            owner = ''
        elif '/_rels/' in name:
            directory, filename = name.rsplit('/_rels/', 1)
            owner = directory + '/' + filename[:-5]
            if owner not in parts:
                raise Refusal('orphan_relationships')
        else:
            raise Refusal('invalid_relationships')
        ids = set()
        for rel in root:
            rid, target, kind = rel.get('Id'), rel.get('Target'), rel.get('Type')
            mode = rel.get('TargetMode', 'Internal')
            if rel.tag != '{' + P + '}Relationship' or not rid or rid in ids or not target or not kind or mode not in ('Internal', 'External'):
                raise Refusal('invalid_relationships')
            ids.add(rid)
            if mode == 'External':
                if name == '_rels/.rels' and kind == R + '/officeDocument':
                    raise Refusal('external_main')
                continue  # Relationship metadata only; never fetch any URI.
            if '\\' in target or any(ch in target for ch in ':?#%'):
                raise Refusal('unsafe_relationship_target')
            resolved = posixpath.normpath(posixpath.join(posixpath.dirname(owner), target))
            if resolved.startswith('/'):
                resolved = resolved[1:]
            if not safe_name(resolved) or resolved not in parts:
                raise Refusal('dangling_relationship')
            links.append((owner, kind, resolved))
            if name == '_rels/.rels' and kind == R + '/officeDocument':
                if main is not None:
                    raise Refusal('ambiguous_main')
                main = resolved
    if main is None or roots.get(main) is None or roots[main].tag != '{' + W + '}document':
        raise Refusal('missing_main')
    if overrides.get('/' + main) != 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml':
        raise Refusal('unsupported_main_type')
    story_parts = {main}
    for owner, kind, resolved in links:
        if owner == main and kind in {R + '/' + value for value in ['header', 'footer', 'footnotes', 'endnotes']}:
            story_parts.add(resolved)
    return Package(digest(data), parts, roots, main, namespaces, story_parts, metadata)


def walk_paths(root):
    def visit(node, path):
        yield node, path
        counts = {}
        for child in node:
            if not isinstance(child.tag, str):
                continue
            counts[child.tag] = counts.get(child.tag, 0) + 1
            step = {**qname(child.tag), 'index': counts[child.tag]}
            yield from visit(child, path + [step])
    yield from visit(root, [{**qname(root.tag), 'index': 1}])


def resolve(root, path):
    if not isinstance(path, list) or not path or len(path) > 128:
        raise Refusal('invalid_locator')
    for step in path:
        if (not isinstance(step, dict) or set(step) != {'namespace', 'localName', 'index'} or
            not isinstance(step['namespace'], str) or not isinstance(step['localName'], str) or
            not step['localName'] or type(step['index']) is not int or step['index'] < 1):
            raise Refusal('invalid_locator')
    if path[0] != {**qname(root.tag), 'index': 1}:
        raise Refusal('missing_target')
    if any(step['namespace'] != W or step['localName'] not in ANCESTORS for step in path[:-1]):
        raise Refusal('unsupported_target')
    node = root
    for step in path[1:]:
        children = [child for child in node if qname(child.tag) == {k: step[k] for k in ('namespace', 'localName')}]
        if step['index'] > len(children):
            raise Refusal('missing_target')
        node = children[step['index'] - 1]
    if node.tag != '{' + W + '}p':
        raise Refusal('unsupported_target')
    return node


def paragraph_text(node):
    # This initial projection supports ordinary run text, not fields, revisions, math,
    # hyperlinks, drawing text or content controls. Refuse rather than flatten ambiguity.
    supported = {'p', 'pPr', 'r', 'rPr', 't', 'tab', 'br', 'cr'}
    if any(isinstance(element.tag, str) and element.tag.startswith('{' + W + '}') and
           (element.tag.split('}', 1)[1].endswith('Change') or
            element.tag.split('}', 1)[1] in {'ins', 'del', 'moveFrom', 'moveTo'})
           for element in node.iter()):
        raise Refusal('unsupported_target')
    def visit(element, properties=False):
        if not isinstance(element.tag, str):
            raise Refusal('unsupported_target')
        if properties or element.tag in ('{' + W + '}pPr', '{' + W + '}rPr'):
            return ''
        if not element.tag.startswith('{' + W + '}') or element.tag.split('}', 1)[1] not in supported:
            raise Refusal('unsupported_target')
        if element.tag == '{' + W + '}t':
            if len(element):
                raise Refusal('unsupported_target')
            return element.text or ''
        if element.tag in ('{' + W + '}tab', '{' + W + '}br', '{' + W + '}cr'):
            if len(element) or element.text or element.get('{' + W + '}type') not in (None, 'textWrapping'):
                raise Refusal('unsupported_target')
            return '\t' if element.tag == '{' + W + '}tab' else '\n'
        if (element.text or '').strip() or any((child.tail or '').strip() for child in element):
            raise Refusal('unsupported_target')
        return ''.join(visit(child) for child in element)
    text = visit(node)
    if len(text.encode('utf8')) > 65_536:
        raise Refusal('block_text_limit')
    return text


def inspect(data: bytes, version_id: str):
    try:
        uuid.UUID(version_id)
    except (ValueError, TypeError, AttributeError):
        raise Refusal('invalid_version') from None
    package = read_package(data)
    anchors, excluded = [], []
    for part, root in sorted(package.roots.items()):
        if part not in package.story_parts or root.tag not in {'{' + W + '}' + story for story in STORIES}:
            continue
        for node, path in walk_paths(root):
            if node.tag != '{' + W + '}p':
                continue
            locator = {'partUri': '/' + part, 'path': path}
            try:
                resolve(root, path)
                text = paragraph_text(node)
            except Refusal as error:
                excluded.append({**locator, 'reason': str(error)})
                continue
            anchor_key = package.input_sha256 + ':' + digest(canonical(locator))
            anchors.append({'anchorId': str(uuid.uuid5(uuid.UUID(version_id), anchor_key)),
                **locator, 'text': text, 'textSha256': digest(text.encode('utf8')),
                'nodeSha256': node_digest(node)})
    return {'schemaVersion': 1, 'inputVersionId': version_id, 'inputSha256': package.input_sha256,
            'projection': PROFILE, 'projectionSha256': digest(canonical(PROFILE)),
            'anchors': anchors, 'excluded': excluded}


def verify_anchor(package, projection, anchor):
    if projection.get('schemaVersion') != 1:
        raise Refusal('stale_projection')
    if projection.get('inputSha256') != package.input_sha256:
        raise Refusal('stale_binary')
    if projection.get('projection') != PROFILE or projection.get('projectionSha256') != digest(canonical(PROFILE)):
        raise Refusal('stale_projection')
    part = anchor.get('partUri', '')
    if not part.startswith('/') or part[1:] not in package.roots:
        raise Refusal('missing_part')
    if part[1:] not in package.story_parts:
        raise Refusal('unsupported_target')
    node = resolve(package.roots[part[1:]], anchor.get('path'))
    text = paragraph_text(node)
    locator = {'partUri': part, 'path': anchor['path']}
    try:
        expected_id = str(uuid.uuid5(uuid.UUID(projection['inputVersionId']), package.input_sha256 + ':' + digest(canonical(locator))))
    except (KeyError, ValueError, TypeError):
        raise Refusal('invalid_version') from None
    if anchor.get('anchorId') != expected_id or anchor.get('text') != text or anchor.get('textSha256') != digest(text.encode('utf8')) or anchor.get('nodeSha256') != node_digest(node):
        raise Refusal('target_mismatch')
    return node


def replacement_text(text, start, end, expected, replacement):
    if type(start) is not int or type(end) is not int or not 0 <= start < end:
        raise Refusal('invalid_range')
    try:
        data = text.encode('utf8')
        old = expected.encode('utf8')
        replacement.encode('utf8')
        before, selected, after = data[:start].decode('utf8'), data[start:end].decode('utf8'), data[end:].decode('utf8')
    except (UnicodeError, AttributeError):
        raise Refusal('invalid_text') from None
    if end > len(data) or selected != expected or not old or '\x00' in replacement:
        raise Refusal('target_mismatch')
    positions = sum(data[i:i + len(old)] == old for i in range(len(data)))
    if positions != 1:
        raise Refusal('ambiguous_range')
    return before + replacement + after


def validate_delta(before: bytes, after: bytes, projection, anchor, expected_text: str):
    original, candidate = read_package(before), read_package(after)
    if any(element.tag == '{' + W + '}documentProtection' for root in original.roots.values() for element in root.iter()):
        raise Refusal('protected_document_unsupported')
    verify_anchor(original, projection, anchor)
    if set(original.parts) != set(candidate.parts):
        raise Refusal('part_inventory_changed')
    if original.namespaces != candidate.namespaces:
        # Preserve declaration placement/bindings conservatively, including QName-valued
        # compatibility attributes that an expanded-name tree alone cannot interpret.
        raise Refusal('namespace_declarations_changed')
    if original.document_metadata != candidate.document_metadata:
        raise Refusal('xml_document_metadata_changed')
    target_part = anchor['partUri'][1:]
    original_node = resolve(original.roots[target_part], anchor['path'])
    candidate_node = resolve(candidate.roots[target_part], anchor['path'])
    if paragraph_text(candidate_node) != expected_text:
        raise Refusal('candidate_text_mismatch')
    for part in original.parts:
        if part == target_part:
            left, right = copy.deepcopy(original.roots[part]), copy.deepcopy(candidate.roots[part])
            for root in (left, right):
                node = resolve(root, anchor['path'])
                tail = node.tail
                node.clear()
                node.tag = '{urn:open-legal-workbench:proof:1}exact-target'
                node.tail = tail
            if xml_tree(left) != xml_tree(right):
                raise Refusal('outside_target_changed')
        elif part in original.roots:
            if xml_tree(original.roots[part]) != xml_tree(candidate.roots[part]):
                raise Refusal('outside_target_changed')
        elif original.parts[part] != candidate.parts[part]:
            raise Refusal('outside_target_changed')
    return {'schemaVersion': 1, 'validator': 'exact-package-delta-v1', 'inputSha256': original.input_sha256,
            'outputSha256': candidate.input_sha256, 'targetPartUri': anchor['partUri'],
            'beforeNodeSha256': node_digest(original_node), 'afterNodeSha256': node_digest(candidate_node),
            'afterTextSha256': digest(expected_text.encode('utf8')), 'status': 'passed',
            'intraTargetFormattingVerified': False, 'wordCompatibilityVerified': False,
            'scope': 'exact named paragraph and package delta; not complete ECMA-376 or Word validation'}
