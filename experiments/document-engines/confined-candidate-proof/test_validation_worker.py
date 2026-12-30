"""Owned synthetic unit controls for fixed confined validation entry and descriptor closure."""
import base64
import copy
import importlib.util
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parent
sys.path.insert(0, str(SOURCE.parent / 'saved-candidate-proof'))
from test_validation import VERSION, change, fixtures, parts
from test_declaration import lower_labels
import validation_worker as worker
import validation_bootstrap as bootstrap


def request(original, raw, operation=None):
    projection = worker.opc.inspect(original, VERSION)
    operation = {'operation': 'noop'} if operation is None else operation
    return {'schemaVersion': 1, 'profileId': worker.PROFILE,
            'originalBase64': base64.b64encode(original).decode(),
            'rawCandidateBase64': base64.b64encode(raw).decode(),
            'originalSha256': worker.digest(original), 'rawCandidateSha256': worker.digest(raw),
            'originalVersionId': VERSION, 'originalProjection': projection,
            'sourceProjectionPayloadSha256': worker.digest(worker.canonical(projection)),
            'operation': operation, 'operationSha256': worker.digest(worker.canonical(operation))}


class ConfinedValidationControls(unittest.TestCase):
    def setUp(self):
        self.original = fixtures.fixture_bytes('unicode-split-runs')
        self.raw = lower_labels(self.original)

    def refused(self, code, value):
        with self.assertRaisesRegex(worker.Refusal, '^' + code + '$'):
            worker.process(value)

    def test_noop_retains_raw_refusal_and_explicit_transform_then_validates_exact_final_bytes(self):
        result = worker.process(request(self.original, self.raw))
        self.assertEqual(result['status'], 'validated')
        self.assertEqual(result['rawValidation']['reason'], 'xml_document_metadata_changed')
        self.assertEqual(result['finalValidation']['status'], 'passed')
        self.assertEqual(result['exactAttributeValidation']['status'], 'passed')
        final = base64.b64decode(result['finalCandidateBase64'])
        self.assertEqual(result['binding']['finalCandidateSha256'], worker.digest(final))
        self.assertEqual(result['finalValidation']['outputSha256'], worker.digest(final))
        self.assertEqual(result['projection']['inputSha256'], worker.digest(final))
        self.assertNotEqual(result['projection']['inputVersionId'], VERSION)
        self.assertEqual(result['receiptOrder'], ['raw-validation', 'declaration-label-transform', 'final-byte-validation', 'final-byte-projection'])
        self.assertFalse(result['transform']['substantiveValidationPerformed'])
        self.assertFalse(result['productCandidateCommitted'])

    def test_v2_exact_touched_leaf_policy_preserves_v1_refusal(self):
        projection = worker.opc.inspect(self.original, VERSION)
        anchor = next(anchor for anchor in projection['anchors'] if '30 days' in anchor['text'])
        start = anchor['text'].encode().index(b'30 days')
        operation = {'operation': 'literal-edit-space-preserve', 'projection': projection,
                     'anchor': anchor, 'start': start, 'end': start + 7, 'replacement': '60 days'}
        raw = change(self.raw, 'word/document.xml', '<w:t>30 days</w:t>', '<w:t xml:space="preserve">60 days</w:t>')
        result = worker.process(request(self.original, raw, operation))
        self.assertEqual(result['finalValidation']['status'], 'passed')
        self.assertEqual(result['exactAttributeValidation']['reason'], 'intra_target_changed')

    def test_malformed_zip_and_unsafe_or_malformed_xml_are_not_repaired(self):
        value = request(self.original, self.raw)
        for malformed in [b'not a zip', change(self.raw, 'word/document.xml', '<w:body>', '<w:body><unclosed>'),
                          change(self.raw, 'word/document.xml', '<w:document', '<!DOCTYPE x [<!ENTITY z "entity">]><w:document')]:
            changed = {**value, 'rawCandidateBase64': base64.b64encode(malformed).decode(), 'rawCandidateSha256': worker.digest(malformed)}
            with self.assertRaises(worker.Refusal):
                worker.process(changed)

    def test_substantive_settings_formatting_and_outside_target_changes_survive_transform_and_refuse(self):
        for part, old, new in [('word/settings.xml', '<w:zoom', '<w:trackRevisions/><w:zoom'),
                               ('word/document.xml', '<w:b/>', '<w:i/>'),
                               ('word/styles.xml', 'Liberation Serif', 'Unapproved face')]:
            with self.subTest(part=part):
                self.refused('package_content_changed', request(self.original, change(self.raw, part, old, new)))

    def test_full_original_inventory_and_anchor_authority_are_regenerated(self):
        value = request(self.original, self.raw)
        for alteration in ['anchor-text', 'drop-anchor', 'excluded', 'node-hash']:
            changed = copy.deepcopy(value)
            projection = changed['originalProjection']
            if alteration == 'anchor-text':
                projection['anchors'][0]['text'] += ' forged'
            elif alteration == 'drop-anchor':
                projection['anchors'].pop()
            elif alteration == 'excluded':
                projection['excluded'].append({'partUri': '/forged'})
            else:
                projection['anchors'][0]['nodeSha256'] = '0' * 64
            changed['sourceProjectionPayloadSha256'] = worker.digest(worker.canonical(projection))
            self.refused('stale_projection', changed)
        for alias in (True, 1.0):
            changed = copy.deepcopy(value)
            changed['originalProjection']['schemaVersion'] = alias
            # Even preserving the genuine digest must not exploit Python's True == 1 equality.
            self.refused('stale_projection', changed)
        changed = copy.deepcopy(value)
        changed['originalSha256'] = '0' * 64
        self.refused('stale_binary', changed)

    def test_closed_request_schema_canonical_base64_digest_and_integer_types(self):
        value = request(self.original, self.raw)
        for changed in [{**value, 'extra': 1}, {**value, 'schemaVersion': True}, {**value, 'schemaVersion': 1.0},
                        {**value, 'rawCandidateBase64': value['rawCandidateBase64'] + '\n'},
                        {**value, 'operationSha256': '0' * 64},
                        {**value, 'operation': {'operation': 'noop', 'waiver': True}}]:
            with self.assertRaises(worker.Refusal):
                worker.process(changed)
        self.assertRaises(worker.Refusal, worker.unique, [('key', 1), ('key', 2)])

    def test_independent_acceptance_failure_and_candidate_size_are_not_success(self):
        with patch.object(worker, 'validate', side_effect=worker.Refusal('independent_refusal')):
            self.refused('independent_refusal', request(self.original, self.raw))
        oversized = b'x' * (worker.MAX_CANDIDATE + 1)
        self.refused('candidate_limit', request(self.original, oversized))

    def test_descriptor_closure_covers_numbers_above_lowered_limit_and_verifies(self):
        with patch.object(bootstrap.os, 'listdir', side_effect=[['0', '1', '2', '31', '511', '512'], ['0', '1', '2', '99']]), \
             patch.object(bootstrap.os, 'close') as close, \
             patch.object(bootstrap.os, 'fstat', side_effect=OSError(9, 'closed')):
            bootstrap.close_nonstandard_descriptors()
            self.assertEqual([call.args[0] for call in close.call_args_list], [31, 511, 512])
        with patch.object(bootstrap.os, 'listdir', side_effect=[['511'], ['511']]), \
             patch.object(bootstrap.os, 'close'), patch.object(bootstrap.os, 'fstat', return_value=object()):
            self.assertRaises(RuntimeError, bootstrap.close_nonstandard_descriptors)

    def test_unverified_descriptor_error_fails_closed(self):
        with patch.object(bootstrap.os, 'listdir', return_value=['511']), \
             patch.object(bootstrap.os, 'close', side_effect=OSError(1, 'forbidden')):
            self.assertRaises(OSError, bootstrap.close_nonstandard_descriptors)


if __name__ == '__main__':
    unittest.main()
