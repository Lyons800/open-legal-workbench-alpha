"""Narrow serializer adapter: restore only verified UTF-8 declaration label casing."""
from __future__ import annotations

import argparse
import io
import json
from pathlib import Path
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from validation import Refusal, opc

MAX_HEADER = 256
SPACE = b' \t\r\n'


def _declaration(data):
    """Return exact header bytes and optional encoding-value range, without XML rewriting.

    OPC parsing has already checked XML safety. This separate anchored byte grammar accepts
    only XML 1.0's ordered version/encoding/standalone attributes within 256 bytes. UTF-8
    BOMs and other encoding signatures are deliberately outside this adapter's profile.
    """
    if data.startswith((b'\xef\xbb\xbf', b'\xff\xfe', b'\xfe\xff', b'\x00\x00\xfe\xff')):
        raise Refusal('declaration_profile_unsupported')
    if b'\x00' in data:
        raise Refusal('declaration_profile_unsupported')
    if not data.startswith(b'<?xml') or len(data) <= 5 or data[5] not in SPACE:
        return b'', None
    close = data.find(b'?>', 0, MAX_HEADER)
    if close < 0:
        raise Refusal('declaration_profile_unsupported')
    header = data[:close + 2]
    position = 5
    attributes = []
    while position < close:
        first = position
        while position < close and header[position] in SPACE:
            position += 1
        if position == close:
            break
        if position == first:
            raise Refusal('declaration_profile_unsupported')
        begin = position
        while position < close and 97 <= header[position] <= 122:
            position += 1
        name = header[begin:position]
        while position < close and header[position] in SPACE:
            position += 1
        if position >= close or header[position] != ord('='):
            raise Refusal('declaration_profile_unsupported')
        position += 1
        while position < close and header[position] in SPACE:
            position += 1
        if position >= close or header[position] not in (ord('"'), ord("'")):
            raise Refusal('declaration_profile_unsupported')
        quote = header[position]
        position += 1
        value_start = position
        while position < close and header[position] != quote:
            position += 1
        if position >= close:
            raise Refusal('declaration_profile_unsupported')
        attributes.append((name, header[value_start:position], (value_start, position)))
        position += 1
    names = [name for name, _value, _range in attributes]
    if names not in ([b'version'], [b'version', b'encoding'],
                      [b'version', b'standalone'], [b'version', b'encoding', b'standalone']):
        raise Refusal('declaration_profile_unsupported')
    if attributes[0][1] != b'1.0':
        raise Refusal('declaration_profile_unsupported')
    encoding_range = None
    for name, value, location in attributes[1:]:
        if name == b'encoding':
            if value not in (b'UTF-8', b'utf-8'):
                raise Refusal('declaration_profile_unsupported')
            encoding_range = location
        elif value not in (b'yes', b'no'):
            raise Refusal('declaration_profile_unsupported')
    return header, encoding_range


def _metadata_equal(before, raw):
    if len(before) != len(raw):
        return False
    for left, right in zip(before, raw):
        if left == right:
            continue
        if not (left[0] == right[0] == 'declaration' and len(left) == len(right) == 4 and
                left[1] == right[1] and left[3] == right[3] and
                left[2] == 'UTF-8' and right[2] == 'utf-8'):
            return False
    return True


def restore_declaration_labels(original: bytes, raw: bytes):
    """Return derived bytes plus receipt; never substitute original XML bodies or parts."""
    before, candidate = opc.read_package(original), opc.read_package(raw)
    if set(before.parts) != set(candidate.parts):
        raise Refusal('part_inventory_changed')
    if before.namespaces != candidate.namespaces:
        raise Refusal('namespace_declarations_changed')
    changed = []
    derived_parts = dict(candidate.parts)
    for part in sorted(before.parts):
        if len(part.encode('utf8')) > 512:
            raise Refusal('declaration_profile_unsupported')
        if part not in before.roots:
            continue
        old_header, old_range = _declaration(before.parts[part])
        raw_header, raw_range = _declaration(candidate.parts[part])
        if not _metadata_equal(before.document_metadata[part], candidate.document_metadata[part]):
            raise Refusal('xml_document_metadata_changed')
        if old_header == raw_header:
            continue
        if old_range is None or raw_range is None or old_range != raw_range:
            raise Refusal('declaration_profile_unsupported')
        start, end = old_range
        if (old_header[start:end] != b'UTF-8' or raw_header[start:end] != b'utf-8' or
                old_header[:start] != raw_header[:start] or old_header[end:] != raw_header[end:]):
            raise Refusal('declaration_profile_unsupported')
        value = candidate.parts[part]
        restored = value[:start] + b'UTF-8' + value[end:]
        if len(restored) != len(value) or restored[:start] != value[:start] or restored[end:] != value[end:]:
            raise Refusal('declaration_profile_unsupported')
        derived_parts[part] = restored
        changed.append({'partUri': '/' + part, 'rawPartSha256': opc.digest(value),
                        'derivedPartSha256': opc.digest(restored)})
    if changed:
        # Deliberate fixed ZIP container writer, not copied metadata or hidden repair.
        output = io.BytesIO()
        with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
            for part, value in sorted(derived_parts.items()):
                entry = ZipInfo(part, (1980, 1, 1, 0, 0, 0))
                entry.compress_type = ZIP_DEFLATED
                archive.writestr(entry, value)
        derived = output.getvalue()
        verified = opc.read_package(derived)
        if verified.parts != derived_parts:
            raise Refusal('declaration_profile_unsupported')
    else:
        derived = raw
    return derived, {'schemaVersion': 1, 'adapter': 'utf8-declaration-label-restoration-v1',
                     'status': 'derived', 'originalSha256': before.input_sha256,
                     'rawCandidateSha256': candidate.input_sha256, 'derivedCandidateSha256': opc.digest(derived),
                     'changedParts': changed, 'substantiveValidationPerformed': False}


def _read(path):
    with path.open('rb') as source:
        value = source.read(opc.MAX_ARCHIVE + 1)
    if len(value) > opc.MAX_ARCHIVE:
        raise Refusal('archive_limit')
    return value


def main():
    parser = argparse.ArgumentParser(description='Restore verified declaration label casing in synthetic OPC bytes')
    parser.add_argument('--original', required=True, type=Path)
    parser.add_argument('--raw', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    args = parser.parse_args()
    try:
        # Require a separate output; preserve immutable original and raw receipts.
        if args.output.resolve() in (args.original.resolve(), args.raw.resolve()):
            raise Refusal('output_must_be_separate')
        derived, report = restore_declaration_labels(_read(args.original), _read(args.raw))
        with args.output.open('xb') as output:
            output.write(derived)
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
