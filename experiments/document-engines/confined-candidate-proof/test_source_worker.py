"""Synthetic controls for exact source reproduction; production executes this in confinement."""
import base64
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[3]
SERVICE = ROOT / 'services/document-candidates/confined-candidate-proof'
sys.path.insert(0, str(SERVICE))
import source_worker as worker


class SourcePreparationControls(unittest.TestCase):
    def setUp(self):
        original = (ROOT / 'experiments/document-engines/fixtures/01-plain.docx').read_bytes()
        extraction = worker.inspect_binding.extract.extract_document(original, worker.inspect_binding.extract.DOCX_MEDIA_TYPE)
        normalized = extraction['normalizedText'].encode('utf8')
        self.request = {'schemaVersion': 1, 'profileId': worker.PROFILE, 'operation': 'prepare-source',
                        'originalBase64': base64.b64encode(original).decode(), 'originalSha256': worker.digest(original),
                        'originalVersionId': 'd856652d-d60e-4ebc-a2a6-33fc7287ed54',
                        'extractorId': extraction['extractorId'], 'extractorVersion': extraction['extractorVersion'],
                        'extractionConfigurationSha256': worker.digest(json.dumps({'schemaVersion': 1, 'mediaType': worker.inspect_binding.extract.DOCX_MEDIA_TYPE, 'representation': 'accepted-main-body-text', 'lineEndings': 'lf'}, separators=(',', ':')).encode()),
                        'warnings': extraction['warnings'], 'extractionTextSha256': worker.digest(normalized), 'startByte': 0, 'endByte': 5,
                        'selectedTextSha256': worker.digest(normalized[:5]), 'replacement': 'Owned replacement 😀'}

    def test_exact_version_extraction_range_and_locator_are_reproduced(self):
        result = worker.prepare(self.request)
        self.assertEqual(result['status'], 'prepared')
        self.assertEqual(result['edit']['expectedText'], 'SYNTH')
        self.assertEqual(result['edit']['range'], {'start': 0, 'end': 5})
        self.assertEqual(result['projection']['inputVersionId'], self.request['originalVersionId'])
        anchor = next(item for item in result['projection']['anchors'] if item['anchorId'] == result['edit']['sourceAnchorId'])
        self.assertEqual(anchor['textSha256'], result['edit']['fullTextSha256'])

    def test_stale_extraction_selection_binary_and_unknown_fields_refuse(self):
        for override in [{'extractionTextSha256': '0' * 64}, {'selectedTextSha256': '0' * 64},
                         {'originalSha256': '0' * 64}, {'startByte': 0, 'endByte': 1000000}, {'extra': True}]:
            with self.subTest(override=list(override)):
                with self.assertRaises(Exception):
                    worker.prepare({**self.request, **override})

    def test_selection_crossing_generated_block_boundary_cannot_retarget(self):
        original = base64.b64decode(self.request['originalBase64'])
        normalized = worker.inspect_binding.extract.extract_document(original, worker.inspect_binding.extract.DOCX_MEDIA_TYPE)['normalizedText'].encode('utf8')
        boundary = normalized.index(b'\n')
        changed = {**self.request, 'startByte': boundary - 1, 'endByte': boundary + 2,
                   'selectedTextSha256': worker.digest(normalized[boundary - 1:boundary + 2])}
        with self.assertRaisesRegex(worker.Refusal, 'source_binding_unsupported'):
            worker.prepare(changed)

    def test_replacement_extractor_and_warning_policy_is_enforced_before_mutation(self):
        for override in [{'replacement': ''}, {'replacement': 'x' * 16385}, {'replacement': '\x00'},
                         {'replacement': '\ufffe'}, {'replacement': '\uffff'}, {'replacement': '\n'},
                         {'extractorId': 'unapproved'}, {'extractorVersion': 'unknown'},
                         {'extractionConfigurationSha256': '0' * 64}, {'warnings': ['forged']}]:
            with self.subTest(override=list(override)):
                with self.assertRaises(Exception): worker.prepare({**self.request, **override})
