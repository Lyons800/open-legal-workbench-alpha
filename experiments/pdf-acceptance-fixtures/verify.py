"""Independent readback; authoring-tool parser is not candidate adoption evidence."""
import hashlib
import io
import json
from pathlib import Path
from pypdf import PdfReader

root = Path(__file__).resolve().parent
manifest = json.loads((root / 'manifest.json').read_text())
observations = []
for item in manifest['files']:
    data = (root / 'pdfs' / item['filename']).read_bytes()
    assert len(data) == item['bytes'] and hashlib.sha256(data).hexdigest() == item['sha256']
    expected = item['expected']
    reader = PdfReader(io.BytesIO(data), strict=True, password=expected.get('syntheticPassword'))
    assert len(reader.pages) == expected['pages']
    assert b'/FontFile' not in data
    observation = {'filename': item['filename'], 'strictReopen': True, 'pages': len(reader.pages),
                   'fontProgramsAbsent': True, 'encrypted': reader.is_encrypted}
    if expected.get('encrypted'):
        encrypt = reader.trailer['/Encrypt']
        assert reader.is_encrypted and encrypt['/V'] == 5 and encrypt['/R'] == 6 and encrypt['/Length'] == 256
        assert 'OWNED_EXACT_INPUT_SIZE' in reader.pages[0].extract_text()
        observation['encryption'] = {'V': 5, 'R': 6, 'bits': 256, 'knownSyntheticPasswordReadback': True}
    elif 'annotation' in expected:
        annotations = [a.get_object() for a in reader.pages[0]['/Annots']]
        annotation = next(a for a in annotations if a['/Subtype'] == '/' + expected['annotation'])
        form = annotation['/AP']['/N']
        rect = annotation['/Rect']
        assert list(form['/BBox']) == [0, 0, rect[2] - rect[0], rect[3] - rect[1]]
        assert len(form.get_data()) > 0
        observation['annotation'] = {'subtype': str(annotation['/Subtype']), 'appearanceBytes': len(form.get_data()),
                                     'rect': list(rect), 'bbox': list(form['/BBox'])}
        if expected['annotation'] == 'Redact':
            assert 'OWNED UNDERLYING TEXT - NOT SECURELY REDACTED' in reader.pages[0].extract_text()
            observation['underlyingTextDeliberatelyRetained'] = True
    elif item['filename'] == 'inert-actions.pdf':
        action = reader.trailer['/Root']['/OpenAction']
        assert action['/S'] == '/JavaScript' and action['/JS'] == 'globalThis.__ownedPdfExecuted = true;'
        annotations = [a.get_object() for a in reader.pages[0]['/Annots']]
        assert any(a.get('/A', {}).get('/URI') == expected['uri'] for a in annotations)
        observation['inertActionEntriesVerified'] = True
    elif item['filename'] == 'acroform.pdf':
        fields = reader.get_fields()
        assert fields['owned-field']['/V'] == 'OWNED_FORM_VALUE'
        widgets = [a.get_object() for a in reader.pages[0]['/Annots'] if a.get_object()['/Subtype'] == '/Widget']
        assert len(widgets) == 1 and widgets[0]['/T'] == 'owned-field' and widgets[0]['/V'] == 'OWNED_FORM_VALUE'
        assert len(widgets[0]['/AP']['/N'].get_data()) > 0
        observation['canonicalFieldAndWidgetAgree'] = True
    elif item['filename'] == 'blank-interleaved.pdf':
        assert 'BEFORE_EMPTY_PAGE' in reader.pages[0].extract_text()
        assert reader.pages[1].extract_text() == ''
        assert 'AFTER_EMPTY_PAGE' in reader.pages[2].extract_text()
        observation['physicalBlankPage'] = 2
    elif item['filename'].startswith('text-'):
        extracted = reader.pages[0].extract_text(extraction_mode='plain')
        count = len(extracted.encode('utf-8'))
        assert count == expected['claimedTextBytes'], (item['filename'], count, expected['claimedTextBytes'])
        assert extracted == 'A' * (count - 1) + '\n'
        observation['independentlyMeasuredPlainUtf8Bytes'] = count
        observation['scope'] = 'authoring-tool readback; candidate pypdf6.21.4 runtime caps still require actual measurement'
    elif item['filename'].startswith('input-'):
        assert 'OWNED_EXACT_INPUT_SIZE' in reader.pages[0].extract_text()
        observation['actualOriginalBytes'] = len(data)
    observations.append(observation)
result = {'all13StrictReadbacksPassed': len(observations) == 13, 'parserVersion': 'pypdf6.10.0 authoring/readback only',
          'candidateRuntimeAdoption': False, 'visualFidelityAcceptance': False, 'files': observations}
(root / 'verification.json').write_text(json.dumps(result, indent=2) + '\n')
print(json.dumps({'verified': len(observations), 'textBoundariesMeasured': [o.get('independentlyMeasuredPlainUtf8Bytes') for o in observations if 'independentlyMeasuredPlainUtf8Bytes' in o], 'candidateRuntimeAdoption': False}))
