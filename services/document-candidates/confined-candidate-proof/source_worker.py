"""Confined exact extraction-to-OOXML preparation. Never searches for a replacement target."""
from pathlib import Path
import json
import sys
import uuid

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent / 'documents'))
import inspect_binding
from validation_worker import PROFILE, MAX_INPUT, MAX_OUTPUT, Refusal, binary, canonical, digest, opc, unique


def prepare(request):
    fields = {'schemaVersion', 'profileId', 'operation', 'originalBase64', 'originalSha256',
              'originalVersionId', 'extractionTextSha256', 'startByte', 'endByte',
              'selectedTextSha256', 'replacement', 'extractorId', 'extractorVersion',
              'extractionConfigurationSha256', 'warnings'}
    if (not isinstance(request, dict) or set(request) != fields or
            type(request['schemaVersion']) is not int or request['schemaVersion'] != 1 or
            request['profileId'] != PROFILE or request['operation'] != 'prepare-source'):
        raise Refusal('invalid_request')
    replacement = request['replacement']
    if (not isinstance(replacement, str) or not replacement or len(replacement.encode('utf8')) > 16384 or
            any(ord(scalar) < 32 or ord(scalar) == 127 or scalar in ('\ufffe', '\uffff') for scalar in replacement)):
        raise Refusal('invalid_replacement')
    media_type = inspect_binding.extract.DOCX_MEDIA_TYPE
    configuration = json.dumps({'schemaVersion': 1, 'mediaType': media_type,
        'representation': 'accepted-main-body-text', 'lineEndings': 'lf'}, separators=(',', ':')).encode('utf8')
    if (request['extractorId'] != 'open-legal-workbench-stdlib-text' or request['extractorVersion'] != '1.0.0' or
            request['extractionConfigurationSha256'] != digest(configuration)):
        raise Refusal('unsupported_extractor')
    original = binary(request['originalBase64'], request['originalSha256'])
    version = str(uuid.UUID(request['originalVersionId']))
    if version != request['originalVersionId']:
        raise Refusal('invalid_request')
    binding = inspect_binding.inspect_binding(original, request['startByte'], request['endByte'])
    if binding['selection']['status'] != 'resolved':
        raise Refusal('source_binding_unsupported')
    reproduction = binding['extraction']
    if (reproduction['extractorId'] != request['extractorId'] or reproduction['extractorVersion'] != request['extractorVersion'] or
            reproduction['warnings'] != request['warnings']):
        raise Refusal('stale_extraction')
    normalized = reproduction['normalizedText'].encode('utf8')
    if digest(normalized) != request['extractionTextSha256']:
        raise Refusal('stale_extraction')
    selected = normalized[request['startByte']:request['endByte']]
    if digest(selected) != request['selectedTextSha256']:
        raise Refusal('stale_selection')
    projection = opc.inspect(original, version)
    target = binding['selection']['target']
    expected_path = [{'namespace': step['namespaceUri'], 'localName': step['localName'],
                      'index': step['sameNameIndex']} for step in target['path']]
    anchors = [anchor for anchor in projection['anchors'] if anchor['partUri'] == target['partUri'] and anchor['path'] == expected_path]
    if len(anchors) != 1:
        raise Refusal('source_binding_unsupported')
    anchor = anchors[0]
    if (anchor['text'] != binding['selection']['paragraphText'] or
            anchor['textSha256'] != target['paragraphTextSha256'] or
            anchor['nodeSha256'] != target['nodeSha256']):
        raise Refusal('source_binding_mismatch')
    edit = {'inputSha256': request['originalSha256'], 'inputVersionId': version,
            'projectionSha256': projection['projectionSha256'], 'sessionVersion': 0,
            'sourceAnchorId': anchor['anchorId'], 'fullTextSha256': anchor['textSha256'],
            'range': {'start': target['startByte'], 'end': target['endByte']},
            'expectedText': selected.decode('utf8'), 'replacement': replacement}
    return {'schemaVersion': 1, 'profileId': PROFILE, 'status': 'prepared',
            'originalSha256': request['originalSha256'], 'extractionTextSha256': request['extractionTextSha256'],
            'selectedTextSha256': request['selectedTextSha256'], 'projection': projection, 'edit': edit}


def main():
    try:
        wire = sys.stdin.buffer.read(MAX_INPUT + 1)
        if not wire or len(wire) > MAX_INPUT or not wire.endswith(b'\n'):
            raise Refusal('invalid_request')
        request = json.loads(wire[:-1].decode('utf8', errors='strict'), object_pairs_hook=unique,
                             parse_constant=lambda _: (_ for _ in ()).throw(Refusal('invalid_request')))
        if canonical(request) + b'\n' != wire:
            raise Refusal('invalid_request')
        output = canonical(prepare(request)) + b'\n'
        if len(output) > MAX_OUTPUT:
            raise Refusal('output_limit')
    except Exception:
        output = canonical({'schemaVersion': 1, 'profileId': PROFILE, 'status': 'refused', 'reason': 'source_binding_refused'}) + b'\n'
    sys.stdout.buffer.write(output)
    return 0


if __name__ == '__main__':
    sys.stderr.write('DOCX_VALIDATION_STARTED\n')
    sys.stderr.flush()
    raise SystemExit(main())
