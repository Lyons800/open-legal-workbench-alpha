"""Behavioral checks for immutable owned inputs and exact unsupported selections."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import generate as corpus


class AcceptanceCorpusTests(unittest.TestCase):
    def test_regeneration_matches_retained_manifest_and_binary_bytes(self):
        retained = corpus.json.loads((Path(__file__).parent / 'manifest.json').read_text())
        with tempfile.TemporaryDirectory() as first, tempfile.TemporaryDirectory() as second:
            self.assertEqual(corpus.generate(Path(first)), retained)
            self.assertEqual(corpus.generate(Path(second)), retained)
            for fixture in retained['fixtures']:
                a, b = Path(first, fixture['file']).read_bytes(), Path(second, fixture['file']).read_bytes()
                self.assertEqual(a, b)
                self.assertEqual(corpus.sha(a), fixture['sha256'])
                # This checks package topology independently of text extraction.
                corpus.structural.read_package(a)

    def test_historical_inputs_keep_all_fifty_original_manifest_hashes(self):
        sources = corpus.fixture_sources()
        self.assertEqual(len(sources), 52)
        historical = [(row, data) for row, data in sources if row['provenance']['kind'] != 'acceptance']
        self.assertEqual(len(historical), 50)
        self.assertEqual(len({row['sha256'] for row, _data in sources}), 52)
        self.assertEqual([row['id'][:2] for row, _data in sources], [f'{number:02}' for number in range(1, 53)])

    def test_changed_historical_source_refuses_instead_of_updating_identity(self):
        original = corpus.structural.fixture_bytes
        with patch.object(corpus.structural, 'fixture_bytes', side_effect=lambda kind: original(kind) + b'changed'):
            with self.assertRaisesRegex(ValueError, 'historical_fixture_changed:41-repeated-body'):
                corpus.fixture_sources()

    def test_unsupported_targets_do_not_select_supported_neighbours(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest = corpus.generate(Path(directory))
            cases = manifest['cases']
            self.assertEqual(len(cases), 65)
            self.assertEqual(len({case['id'] for case in cases}), len(cases))
            refused = [case for case in cases if case['candidateExpectation'] == 'required-refused']
            self.assertEqual(len(refused), 17)
            self.assertTrue(all(case['bindingExpectation']['status'] == 'unsupported' for case in refused))
            by_id = {row['id']: row for row in cases}
            for identity in ['02-styles', '07-table', '16-one-comment', '18-insertion', '22-simple-field',
                             '23-complex-field', '24-bookmark', '25-external-hyperlink', '27-content-control']:
                fixture_cases = [row for row in cases if row['fixtureId'] == identity]
                self.assertEqual(fixture_cases[0]['bindingExpectation'], {'status': 'resolved'})
                self.assertEqual(fixture_cases[1]['bindingExpectation'], {'status': 'unsupported', 'reason': 'unsupported_target'})
                self.assertNotEqual(fixture_cases[0]['selection']['startByte'], fixture_cases[1]['selection']['startByte'])
            self.assertEqual(by_id['48-protected-on-notice']['bindingExpectation']['reason'], 'protected_document')
            # Tracking alone is not a source-binding refusal or an asserted preparation success.
            tracking = by_id['46-tracking-on-notice']
            self.assertEqual(tracking['bindingExpectation'], {'status': 'resolved'})
            self.assertEqual(tracking['candidateExpectation'], 'observe-validated-or-refused')

    def test_repeated_unicode_paragraphs_have_distinct_exact_byte_authority(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest = corpus.generate(Path(directory))
            rows = [row for row in manifest['cases'] if row['fixtureId'] == '52-combined-unicode-repetition']
            self.assertEqual(len(rows), 2)
            self.assertEqual(rows[0]['selection']['selectedText'], rows[1]['selection']['selectedText'])
            self.assertEqual(rows[0]['selection']['selectedText'], '30')
            self.assertGreater(rows[1]['selection']['startByte'], rows[0]['selection']['endByte'])
            fixture = next(row for row in manifest['fixtures'] if row['id'] == rows[0]['fixtureId'])
            data = Path(directory, fixture['file']).read_bytes()
            first = corpus.binding.inspect_binding(data, rows[0]['selection']['startByte'], rows[0]['selection']['endByte'])
            second = corpus.binding.inspect_binding(data, rows[1]['selection']['startByte'], rows[1]['selection']['endByte'])
            self.assertEqual(first['selection']['paragraphText'], second['selection']['paragraphText'])
            self.assertNotEqual(first['selection']['target']['path'], second['selection']['target']['path'])
            self.assertNotEqual(first['selection']['target']['paragraphStartByte'], second['selection']['target']['paragraphStartByte'])


if __name__ == '__main__':
    unittest.main()
