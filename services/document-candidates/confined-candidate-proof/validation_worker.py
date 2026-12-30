"""Fixed confined independent validator; no engine imports and no source repair waiver."""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
from pathlib import Path
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'saved-candidate-proof'))
from validation import Refusal, opc, validate_noop, validate_literal_edit, validate_literal_edit_space_preserve
from declaration import restore_declaration_labels

PROFILE = 'linux-docx-python-candidate-v1'
MAX_INPUT = 12 * 1024 * 1024
MAX_OUTPUT = 1024 * 1024
MAX_CANDIDATE = 512 * 1024


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode('utf8')


def unique(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise Refusal('invalid_request')
        result[key] = value
    return result


def digest(value):
    return hashlib.sha256(value).hexdigest()


def binary(value, expected):
    if not isinstance(value, str) or len(value) > (opc.MAX_ARCHIVE + 2) // 3 * 4:
        raise Refusal('invalid_request')
    try:
        data = base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error):
        raise Refusal('invalid_request') from None
    if not data or len(data) > opc.MAX_ARCHIVE or base64.b64encode(data).decode('ascii') != value:
        raise Refusal('invalid_request')
    if digest(data) != expected:
        raise Refusal('stale_binary')
    return data


def validate(original, candidate, operation):
    if operation == {'operation': 'noop'}:
        return validate_noop(original, candidate)
    if (not isinstance(operation, dict) or
            set(operation) != {'operation', 'projection', 'anchor', 'start', 'end', 'replacement'} or
            operation['operation'] != 'literal-edit-space-preserve'):
        raise Refusal('invalid_request')
    return validate_literal_edit_space_preserve(original, candidate, operation['projection'], operation['anchor'],
                                               operation['start'], operation['end'], operation['replacement'])


def process(request):
    if (not isinstance(request, dict) or
            set(request) != {'schemaVersion', 'profileId', 'originalBase64', 'rawCandidateBase64',
                             'originalSha256', 'rawCandidateSha256', 'originalVersionId', 'operation',
                             'operationSha256', 'originalProjection', 'sourceProjectionPayloadSha256'} or
            type(request['schemaVersion']) is not int or request['schemaVersion'] != 1 or
            request['profileId'] != PROFILE):
        raise Refusal('invalid_request')
    original = binary(request['originalBase64'], request['originalSha256'])
    raw = binary(request['rawCandidateBase64'], request['rawCandidateSha256'])
    if len(raw) > MAX_CANDIDATE:
        raise Refusal('candidate_limit')
    operation = request['operation']
    if digest(canonical(operation)) != request['operationSha256']:
        raise Refusal('stale_operation')
    try:
        source_version = uuid.UUID(request['originalVersionId'])
        if str(source_version) != request['originalVersionId']:
            raise ValueError()
    except (ValueError, TypeError, AttributeError):
        raise Refusal('invalid_version') from None
    # Independently reproduce original authority before invoking either transform or validator.
    original_projection = opc.inspect(original, str(source_version))
    if (canonical(request['originalProjection']) != canonical(original_projection) or
            digest(canonical(original_projection)) != request['sourceProjectionPayloadSha256']):
        raise Refusal('stale_projection')
    if not isinstance(operation, dict):
        raise Refusal('invalid_request')
    if operation.get('operation') != 'noop':
        if canonical(operation.get('projection')) != canonical(original_projection):
            raise Refusal('stale_projection')
        if not any(canonical(operation.get('anchor')) == canonical(anchor) for anchor in original_projection['anchors']):
            raise Refusal('target_mismatch')
    try:
        raw_validation = validate(original, raw, operation)
    except Refusal as error:
        raw_validation = {'schemaVersion': 1, 'status': 'refused', 'reason': str(error)}
    # Transformation is explicit and separate from acceptance. It can only change the
    # verified five declaration-label bytes; final independent validation remains mandatory.
    final, transform = restore_declaration_labels(original, raw)
    if len(final) > MAX_CANDIDATE:
        raise Refusal('candidate_limit')
    final_validation = validate(original, final, operation)
    try:
        exact_attribute_validation = (validate_noop(original, final) if operation['operation'] == 'noop' else
            validate_literal_edit(original, final, operation['projection'], operation['anchor'],
                                  operation['start'], operation['end'], operation['replacement']))
    except Refusal as error:
        exact_attribute_validation = {'schemaVersion': 1, 'status': 'refused', 'reason': str(error)}
    version = str(uuid.uuid5(source_version, 'saved-candidate:' + digest(final)))
    if version == str(source_version):
        raise Refusal('invalid_version')
    projection = opc.inspect(final, version)
    package = opc.read_package(final)
    for anchor in projection['anchors']:
        opc.verify_anchor(package, projection, anchor)
    binding = {'originalSha256': digest(original), 'rawCandidateSha256': digest(raw),
               'finalCandidateSha256': digest(final), 'operationSha256': request['operationSha256'],
               'sourceProjectionPayloadSha256': request['sourceProjectionPayloadSha256'],
               'originalByteLength': len(original), 'rawCandidateByteLength': len(raw), 'finalCandidateByteLength': len(final)}
    # The order is authority: raw refusal/pass, declared transform, final-byte validation.
    return {'schemaVersion': 1, 'profileId': PROFILE, 'status': 'validated', 'binding': binding,
            'rawValidation': raw_validation, 'transform': transform, 'finalValidation': final_validation,
            'exactAttributeValidation': exact_attribute_validation,
            'projection': projection, 'finalCandidateBase64': base64.b64encode(final).decode('ascii'),
            'receiptOrder': ['raw-validation', 'declaration-label-transform', 'final-byte-validation', 'final-byte-projection'],
            'productCandidateCommitted': False}


def main():
    try:
        wire = sys.stdin.buffer.read(MAX_INPUT + 1)
        if not wire or len(wire) > MAX_INPUT or not wire.endswith(b'\n'):
            raise Refusal('invalid_request')
        request = json.loads(wire[:-1].decode('utf8', errors='strict'), object_pairs_hook=unique,
                             parse_constant=lambda _: (_ for _ in ()).throw(Refusal('invalid_request')))
        if canonical(request) + b'\n' != wire:
            raise Refusal('invalid_request')
        result = process(request)
        output = canonical(result) + b'\n'
        if len(output) > MAX_OUTPUT:
            raise Refusal('output_limit')
    except Refusal as error:
        reason = str(error)
        if not reason or len(reason) > 80 or any(c not in 'abcdefghijklmnopqrstuvwxyz_0123456789' for c in reason):
            reason = 'invalid_request'
        output = canonical({'schemaVersion': 1, 'profileId': PROFILE, 'status': 'refused', 'reason': reason}) + b'\n'
    except (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError, MemoryError):
        output = canonical({'schemaVersion': 1, 'profileId': PROFILE, 'status': 'refused', 'reason': 'invalid_request'}) + b'\n'
    sys.stdout.buffer.write(output)
    return 0


if __name__ == '__main__':
    sys.stderr.write('DOCX_VALIDATION_STARTED\n')
    sys.stderr.flush()
    raise SystemExit(main())
