#!/usr/bin/env python3
"""Bounded offline comparison of a candidate and a separately saved Word copy.

This is a narrow semantic inventory audit, not Word or Open XML schema acceptance.
Only package-relative part URIs and digests cross its JSON boundary; no links are fetched.
"""
from __future__ import annotations

import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import posixpath
import re
import stat
import sys
import zipfile
from xml.parsers import expat

ROOT = Path(__file__).resolve().parents[4]
MAX_INPUT = 5 * 1024 * 1024
MAX_PARTS = 512
MAX_TOTAL = 32 * 1024 * 1024
MAX_XML = 4 * 1024 * 1024
MAX_NODES = 100_000
P = 'http://schemas.openxmlformats.org/package/2006/relationships'
C = 'http://schemas.openxmlformats.org/package/2006/content-types'
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
XSI = 'http://www.w3.org/2001/XMLSchema-instance'
WORD = {W, 'http://purl.oclc.org/ooxml/wordprocessingml/main'}
STORIES = {'document', 'hdr', 'ftr', 'footnotes', 'endnotes', 'comments', 'glossaryDocument'}
TEXT = {'t', 'delText', 'instrText', 'delInstrText'}
OTHER_TEXT = {'{http://schemas.openxmlformats.org/officeDocument/2006/math}t',
              '{http://schemas.openxmlformats.org/drawingml/2006/main}t'}
BOUNDARIES = {'p', 'tbl', 'tr', 'tc', 'txbxContent', 'footnote', 'endnote', 'comment'}
CONTROLS = {'tab', 'br', 'cr', 'noBreakHyphen', 'softHyphen', 'sym', 'fldChar',
            'fldSimple', 'footnoteReference', 'endnoteReference', 'bookmarkStart',
            'bookmarkEnd', 'commentReference', 'commentRangeStart', 'commentRangeEnd'}
REVIEW = {'ins', 'del', 'moveFrom', 'moveTo', 'moveFromRangeStart', 'moveFromRangeEnd',
          'moveToRangeStart', 'moveToRangeEnd', 'comment', 'commentReference',
          'commentRangeStart', 'commentRangeEnd', 'customXmlInsRangeStart',
          'customXmlInsRangeEnd', 'customXmlDelRangeStart', 'customXmlDelRangeEnd',
          'customXmlMoveFromRangeStart', 'customXmlMoveFromRangeEnd',
          'customXmlMoveToRangeStart', 'customXmlMoveToRangeEnd', 'cellIns', 'cellDel',
          'cellMerge', 'numberingChange'}


class Refusal(ValueError):
    """No caller-controlled diagnostic text."""


def load_module(name, path):
    specification = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(specification)
    sys.modules[name] = module
    specification.loader.exec_module(module)
    return module


OPC = load_module('word_roundtrip_opc', ROOT / 'services/document-candidates/structural-proof/opc.py')
EXTRACT = load_module('word_roundtrip_extract', ROOT / 'services/documents/extract.py')


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf8')


def digest(value):
    return hashlib.sha256(value).hexdigest()


def safe_name(name):
    # Conservative bounded package URI grammar, never a local filesystem path.
    return (isinstance(name, str) and 0 < len(name) <= 256 and
            bool(re.fullmatch(r'[A-Za-z0-9_\[\]. /+@()-]+', name)) and
            not name.startswith('/') and
            all(piece not in ('', '.', '..') for piece in name.split('/')))


def word_name(node):
    if not isinstance(node.tag, str) or not node.tag.startswith('{'):
        return None
    namespace, name = node.tag[1:].split('}', 1)
    return name if namespace in WORD else None


def namespace_meanings(data):
    """Retain scoped bindings where attribute values can depend on prefixes.

    Expanded element/attribute names alone cannot represent mc:Ignorable, Requires or
    xsi:type. This conservative inventory retains the complete in-scope bindings at
    those attributes, not just root declarations. It deliberately does not waive an
    added/changed unused binding in that scope. Other QName-looking attribute values
    receive the same treatment, without trying to interpret arbitrary schema types.
    """
    parser = expat.ParserCreate(namespace_separator='}')
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    pending = {}
    scopes = [{'xml': 'http://www.w3.org/XML/1998/namespace'}]
    inventory = []
    position = 0
    attributes = {MC + '}' + name for name in
                  ['Ignorable', 'MustUnderstand', 'ProcessContent',
                   'PreserveAttributes', 'PreserveElements']} | {XSI + '}type'}

    def namespace(prefix, uri):
        pending[prefix or ''] = uri or ''

    def start(name, values):
        nonlocal position
        position += 1
        scope = {**scopes[-1], **pending}
        pending.clear()
        scopes.append(scope)
        for attribute, value in sorted(values.items()):
            if (attribute in attributes or
                    (name == MC + '}Choice' and attribute == 'Requires') or
                    re.search(r'(?:^|\s)[A-Za-z_][A-Za-z0-9_.-]*:[A-Za-z_*]', value)):
                inventory.append([position, attribute, sorted(scope.items())])

    def end(_name):
        scopes.pop()

    def forbidden(*_args):
        raise Refusal()

    parser.StartNamespaceDeclHandler = namespace
    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.StartDoctypeDeclHandler = forbidden
    parser.EntityDeclHandler = forbidden
    parser.ExternalEntityRefHandler = forbidden
    try:
        parser.Parse(data, True)
    except expat.ExpatError:
        raise Refusal() from None
    return inventory


def read_package(data):
    if not isinstance(data, bytes) or not data or len(data) > MAX_INPUT:
        raise Refusal()
    parts = {}
    seen = set()
    total = 0
    try:
        with zipfile.ZipFile(io.BytesIO(data), allowZip64=False) as archive:
            entries = archive.infolist()
            if not entries or len(entries) > MAX_PARTS:
                raise Refusal()
            for entry in entries:
                name = entry.orig_filename
                total += entry.file_size
                if (not safe_name(name) or name != entry.filename or
                        name.casefold() in seen or entry.is_dir() or
                        stat.S_IFMT(entry.external_attr >> 16) not in (0, stat.S_IFREG) or
                        entry.flag_bits & ((1 << 0) | (1 << 6) | (1 << 13)) or
                        entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED) or
                        entry.file_size > MAX_TOTAL or total > MAX_TOTAL or
                        entry.file_size > max(1, entry.compress_size) * 300):
                    raise Refusal()
                seen.add(name.casefold())
                with archive.open(entry) as stream:
                    value = stream.read(min(entry.file_size, MAX_TOTAL) + 1)
                if len(value) != entry.file_size:
                    raise Refusal()
                parts[name] = value
    except (OSError, RuntimeError, NotImplementedError, zipfile.BadZipFile,
            zipfile.LargeZipFile, EOFError):
        raise Refusal() from None

    roots = {}
    metadata = {}
    nodes = 0

    def parse(name):
        nonlocal nodes
        if len(parts[name]) > MAX_XML:
            raise Refusal()
        metadata[name] = []
        try:
            root = OPC.parse_xml(parts[name], metadata=metadata[name])
        except (OPC.Refusal, ValueError, UnicodeError):
            raise Refusal() from None
        nodes += sum(1 for _ in root.iter())
        if nodes > MAX_NODES:
            raise Refusal()
        roots[name] = root
        return root

    if '[Content_Types].xml' not in parts:
        raise Refusal()
    types = parse('[Content_Types].xml')
    if types.tag != '{' + C + '}Types':
        raise Refusal()
    defaults, overrides = {}, {}
    for node in types:
        if node.tag == '{' + C + '}Default':
            key = node.get('Extension', '')
            if not key or key in defaults or not node.get('ContentType'):
                raise Refusal()
            defaults[key] = node.get('ContentType')
        elif node.tag == '{' + C + '}Override':
            key = node.get('PartName', '')
            if (not key.startswith('/') or not safe_name(key[1:]) or key in overrides or
                    key[1:] not in parts or not node.get('ContentType')):
                raise Refusal()
            overrides[key] = node.get('ContentType')
        else:
            raise Refusal()
    for name in parts:
        if name == '[Content_Types].xml':
            continue
        content_type = overrides.get('/' + name, defaults.get(name.rsplit('.', 1)[-1]))
        if not content_type:
            raise Refusal()
        if (name.endswith(('.xml', '.rels')) or content_type.endswith('+xml') or
                content_type in {'application/xml', 'text/xml'}):
            parse(name)
    main = None
    for name, root in roots.items():
        if not name.endswith('.rels'):
            continue
        if root.tag != '{' + P + '}Relationships':
            raise Refusal()
        if name == '_rels/.rels':
            owner = ''
        elif '/_rels/' in name:
            directory, filename = name.rsplit('/_rels/', 1)
            owner = directory + '/' + filename[:-5]
            if owner not in parts:
                raise Refusal()
        else:
            raise Refusal()
        ids = set()
        for link in root:
            rid, target, kind = link.get('Id'), link.get('Target'), link.get('Type')
            mode = link.get('TargetMode', 'Internal')
            if (link.tag != '{' + P + '}Relationship' or not rid or rid in ids or
                    not target or not kind or mode not in {'Internal', 'External'}):
                raise Refusal()
            ids.add(rid)
            if mode == 'External':
                if owner == '' and kind == R + '/officeDocument':
                    raise Refusal()
                continue  # Metadata only. No URL is fetched or included in output.
            if any(character in target for character in '\\:?#%'):
                raise Refusal()
            resolved = posixpath.normpath(posixpath.join(posixpath.dirname(owner), target))
            if target.startswith('/'):
                resolved = target[1:]
            if not safe_name(resolved) or resolved not in parts:
                raise Refusal()
            if owner == '' and kind == R + '/officeDocument':
                if main is not None:
                    raise Refusal()
                main = resolved
    if (main != 'word/document.xml' or main not in roots or
            word_name(roots[main]) != 'document' or
            overrides.get('/' + main) != EXTRACT.MAIN_CONTENT_TYPE):
        raise Refusal()
    hashes = {}
    for name, value in parts.items():
        if name in roots:
            # Normalize prefixes only in expanded names. Prefix-valued attributes also
            # bind their exact scoped namespace meanings; there is no blanket xmlns waiver.
            # Preserve parsed text/tails, comments/PIs and before/after-root metadata.
            outer = [item for item in metadata[name] if item[0] != 'declaration']
            hashes[name] = ('canonical-xml', digest(canonical(
                [OPC.xml_tree(roots[name]), outer, namespace_meanings(value)])))
        else:
            hashes[name] = ('binary', digest(value))
    return parts, roots, hashes


def story_inventory(roots):
    inventory = []
    for part, root in sorted(roots.items()):
        if word_name(root) not in STORIES and not any(
                word_name(node) in TEXT or node.tag in OTHER_TEXT for node in root.iter()):
            continue
        tokens = []

        def visit(node):
            name = word_name(node)
            if name in TEXT or node.tag in OTHER_TEXT:
                kind = name if name in TEXT else node.tag
                text = node.text or ''
                if tokens and tokens[-1][0] == kind:
                    tokens[-1][1] += text
                else:
                    tokens.append([kind, text])
                return
            if name in BOUNDARIES:
                identity = node.get('{' + W + '}id') if name in {'footnote', 'endnote', 'comment'} else None
                tokens.append(['start', name, identity])
            if name in CONTROLS:
                tokens.append(['control', name, sorted(node.attrib.items())])
            for child in node:
                visit(child)
            if name in BOUNDARIES:
                tokens.append(['end', name])

        visit(root)
        inventory.append([part, tokens])
    return digest(canonical(inventory))


def review_inventory(roots):
    inventory = []
    for part, root in sorted(roots.items()):
        if part.startswith('word/comments') or word_name(root) == 'comments':
            inventory.append([part, 'complete-comment-part', OPC.xml_tree(root)])
            continue
        for node, path in OPC.walk_paths(root):
            name = word_name(node)
            if name in REVIEW or (name is not None and name.endswith('PrChange')):
                inventory.append([part, path, OPC.xml_tree(node)])
    return digest(canonical(inventory))


def audit(candidate, roundtrip):
    old_parts, old_roots, old_hashes = read_package(candidate)
    new_parts, new_roots, new_hashes = read_package(roundtrip)
    try:
        old_text = EXTRACT.extract_document(candidate, EXTRACT.DOCX_MEDIA_TYPE)['normalizedText']
        new_text = EXTRACT.extract_document(roundtrip, EXTRACT.DOCX_MEDIA_TYPE)['normalizedText']
    except EXTRACT.ExtractionError:
        raise Refusal() from None
    added = sorted(new_parts.keys() - old_parts.keys())
    removed = sorted(old_parts.keys() - new_parts.keys())
    shared = sorted(old_parts.keys() & new_parts.keys())
    changes = {
        'added': [{'part': '/' + name, 'kind': new_hashes[name][0], 'sha256': new_hashes[name][1]}
                  for name in added],
        'removed': [{'part': '/' + name, 'kind': old_hashes[name][0], 'sha256': old_hashes[name][1]}
                    for name in removed],
        'changed': [{'part': '/' + name, 'kind': new_hashes[name][0],
                     'candidateSha256': old_hashes[name][1], 'roundtripSha256': new_hashes[name][1]}
                    for name in shared if old_hashes[name] != new_hashes[name]],
    }
    relationships = []
    for name in sorted(set(old_roots) | set(new_roots)):
        if name.endswith('.rels') and old_hashes.get(name) != new_hashes.get(name):
            relationships.append({'part': '/' + name,
                                  'candidateSha256': old_hashes.get(name, (None, None))[1],
                                  'roundtripSha256': new_hashes.get(name, (None, None))[1]})
    old_binary = {name: value for name, value in old_hashes.items() if value[0] == 'binary'}
    new_binary = {name: value for name, value in new_hashes.items() if value[0] == 'binary'}
    story_equal = story_inventory(old_roots) == story_inventory(new_roots)
    review_equal = review_inventory(old_roots) == review_inventory(new_roots)
    main_equal = old_text == new_text
    binary_equal = old_binary == new_binary
    return {'schemaVersion': 1, 'status': 'audited',
            'candidateSha256': digest(candidate), 'candidateByteLength': len(candidate),
            'roundtripSha256': digest(roundtrip), 'roundtripByteLength': len(roundtrip),
            'safePackageValid': True, 'storyParts': sorted('/' + part for part, root in old_roots.items()
                                                        if word_name(root) in STORIES),
            'partChanges': changes, 'storyTextEqual': story_equal,
            'mainTextEqual': main_equal, 'reviewInventoryEqual': review_equal,
            'binaryPartsEqual': binary_equal, 'relationshipChanges': relationships,
            'requiredInventoriesEqual': bool(not added and not removed and not relationships and
                                             story_equal and main_equal and review_equal and binary_equal),
            'wordAcceptance': False, 'openXmlSchemaValidated': False}


def main():
    try:
        if len(sys.argv) != 3:
            raise Refusal()
        values = []
        for argument in sys.argv[1:]:
            descriptor = os.open(argument, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
            with os.fdopen(descriptor, 'rb') as source:
                information = os.fstat(source.fileno())
                if not stat.S_ISREG(information.st_mode) or information.st_size > MAX_INPUT:
                    raise Refusal()
                value = source.read(MAX_INPUT + 1)
            if len(value) > MAX_INPUT:
                raise Refusal()
            values.append(value)
        result = audit(*values)
        output = canonical(result)
        if len(output) > 512 * 1024:
            raise Refusal()
        sys.stdout.buffer.write(output + b'\n')
        return 0
    except Exception:
        result = {'schemaVersion': 1, 'status': 'refused', 'reason': 'roundtrip_audit_refused',
                  'wordAcceptance': False, 'openXmlSchemaValidated': False}
        sys.stdout.buffer.write(canonical(result) + b'\n')
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
