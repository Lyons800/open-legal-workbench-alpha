"""Controls for the explicit serializer adapter; strict validators remain independent."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from declaration import restore_declaration_labels
from test_validation import VERSION, change, fixtures, parts
from validation import Refusal, opc, validate_literal_edit, validate_noop


def lower_labels(data):
    values = parts(data)
    for part in values:
        if part.endswith(('.xml', '.rels')):
            values[part] = values[part].replace(b'encoding="UTF-8"', b'encoding="utf-8"', 1)
    return fixtures.package_bytes(values)


class DeclarationAdapterControls(unittest.TestCase):
    def setUp(self):
        self.original = fixtures.fixture_bytes('unicode-split-runs')
        self.raw = lower_labels(self.original)

    def refused(self, code, original, raw):
        with self.assertRaisesRegex(Refusal, '^' + code + '$'):
            restore_declaration_labels(original, raw)

    def test_restores_only_verified_five_label_bytes_and_strict_noop_then_passes(self):
        with self.assertRaisesRegex(Refusal, '^xml_document_metadata_changed$'):
            validate_noop(self.original, self.raw)
        derived, report = restore_declaration_labels(self.original, self.raw)
        self.assertEqual(validate_noop(self.original, derived)['status'], 'passed')
        self.assertEqual(len(report['changedParts']), 7)
        self.assertFalse(report['substantiveValidationPerformed'])
        self.assertEqual(report['rawCandidateSha256'], opc.digest(self.raw))
        raw_parts, derived_parts = parts(self.raw), parts(derived)
        changed = {r['partUri'][1:] for r in report['changedParts']}
        for name in raw_parts:
            if name in changed:
                indexes = [i for i, (a, b) in enumerate(zip(raw_parts[name], derived_parts[name])) if a != b]
                self.assertEqual([raw_parts[name][i] for i in indexes], list(b'utf'))
                self.assertEqual([derived_parts[name][i] for i in indexes], list(b'UTF'))
                self.assertEqual(len(raw_parts[name]), len(derived_parts[name]))
            else:
                self.assertEqual(raw_parts[name], derived_parts[name])
        self.assertEqual(self.original, fixtures.fixture_bytes('unicode-split-runs'))
        self.assertEqual(self.raw, lower_labels(self.original))

    def test_already_equal_declarations_return_exact_raw_archive(self):
        derived, report = restore_declaration_labels(self.original, self.original)
        self.assertEqual(derived, self.original)
        self.assertEqual(report['changedParts'], [])
        lower = lower_labels(self.original)
        self.assertEqual(restore_declaration_labels(lower, lower)[0], lower)

    def test_substantive_text_format_settings_and_binary_deltas_survive_and_refuse(self):
        for part, old, new in [
            ('word/document.xml', '>30 days<', '>60 days<'),
            ('word/document.xml', '>30 days<', '>encoding="utf-8"<'),
            ('word/document.xml', '<w:b/>', '<w:i/>'),
            ('word/settings.xml', '<w:zoom', '<w:trackRevisions/><w:zoom'),
            ('word/styles.xml', 'Liberation Serif', 'Changed face'),
        ]:
            raw = change(self.raw, part, old, new)
            derived, _report = restore_declaration_labels(self.original, raw)
            self.assertIn(new.encode(), parts(derived)[part])
            with self.assertRaisesRegex(Refusal, '^package_content_changed$'):
                validate_noop(self.original, derived)
        values = parts(self.original)
        values['customXml/opaque.bin'] = b'\x01\x02\x03'
        values['[Content_Types].xml'] = values['[Content_Types].xml'].replace(b'</Types>', b'<Default Extension="bin" ContentType="application/octet-stream"/></Types>')
        original = fixtures.package_bytes(values)
        raw_values = parts(lower_labels(original))
        raw_values['customXml/opaque.bin'] = b'\x01\x02\x04'
        derived, _report = restore_declaration_labels(original, fixtures.package_bytes(raw_values))
        self.assertEqual(parts(derived)['customXml/opaque.bin'], b'\x01\x02\x04')
        with self.assertRaisesRegex(Refusal, '^package_content_changed$'):
            validate_noop(original, derived)

    def test_literal_edit_only_passes_unchanged_strict_formatting_policy(self):
        projection = opc.inspect(self.original, VERSION)
        anchor = next(a for a in projection['anchors'] if '30 days' in a['text'])
        start = anchor['text'].encode().index(b'30 days')
        raw = change(self.raw, 'word/document.xml', '>30 days<', '>60 days<')
        derived, _report = restore_declaration_labels(self.original, raw)
        self.assertEqual(validate_literal_edit(self.original, derived, projection, anchor, start, start + 7, '60 days')['status'], 'passed')
        collateral = change(raw, 'word/document.xml', '<w:b/>', '<w:i/>')
        derived, _report = restore_declaration_labels(self.original, collateral)
        with self.assertRaisesRegex(Refusal, '^intra_target_changed$'):
            validate_literal_edit(self.original, derived, projection, anchor, start, start + 7, '60 days')

    def test_noncase_header_deltas_and_unknown_encoding_are_refused(self):
        for old, new, code in [
            ('version="1.0" encoding="utf-8"', "version='1.0' encoding=\"utf-8\"", 'declaration_profile_unsupported'),
            ('version="1.0" encoding="utf-8"', 'version="1.0"  encoding="utf-8"', 'declaration_profile_unsupported'),
            ('version="1.0" encoding="utf-8"', 'version="1.0" encoding="UTF8"', 'invalid_xml'),
            ('version="1.0" encoding="utf-8"', 'version="1.0" encoding="ISO-8859-1"', 'declaration_profile_unsupported'),
        ]:
            self.refused(code, self.original, change(self.raw, 'word/document.xml', old, new))
        # A parsed standalone change is a metadata refusal, not a restoration opportunity.
        altered = change(self.raw, 'word/styles.xml', 'standalone="yes"', 'standalone="no"')
        self.refused('xml_document_metadata_changed', self.original, altered)
        reverse = lower_labels(self.original)
        self.refused('xml_document_metadata_changed', reverse, self.original)

    def test_bom_declaration_removal_and_document_nodes_are_refused(self):
        values = parts(self.raw)
        values['word/document.xml'] = b'\xef\xbb\xbf' + values['word/document.xml']
        self.refused('declaration_profile_unsupported', self.original, fixtures.package_bytes(values))
        declaration = '<?xml version="1.0" encoding="utf-8"?>'
        self.refused('xml_document_metadata_changed', self.original, change(self.raw, 'word/document.xml', declaration, ''))
        for addition in ['<!-- changed -->', '<?owned changed?>']:
            altered = change(self.raw, 'word/document.xml', '</w:document>', '</w:document>' + addition)
            self.refused('xml_document_metadata_changed', self.original, altered)

    def test_namespace_inventory_and_unsafe_xml_fail_before_any_restoration(self):
        altered = change(self.raw, 'word/document.xml', 'xmlns:r="' + opc.R + '"', 'xmlns:r="urn:changed"')
        self.refused('namespace_declarations_changed', self.original, altered)
        values = parts(self.raw)
        values['word/extra.xml'] = b'<extra/>'
        self.refused('part_inventory_changed', self.original, fixtures.package_bytes(values))
        values = parts(self.raw)
        values['word/document.xml'] = b'<!DOCTYPE x [<!ENTITY y "value">]><x>&y;</x>'
        self.refused('unsafe_xml', self.original, fixtures.package_bytes(values))

    def test_cli_retains_original_raw_and_refuses_overwriting_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original, raw, output = root / 'original.docx', root / 'raw.docx', root / 'derived.docx'
            original.write_bytes(self.original)
            raw.write_bytes(self.raw)
            command = [sys.executable, str(Path(__file__).with_name('declaration.py')),
                       '--original', str(original), '--raw', str(raw), '--output', str(output)]
            result = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['status'], 'derived')
            self.assertEqual(validate_noop(self.original, output.read_bytes())['status'], 'passed')
            self.assertNotIn(directory, result.stdout)
            self.assertEqual(original.read_bytes(), self.original)
            self.assertEqual(raw.read_bytes(), self.raw)
            result = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(json.loads(result.stdout)['reason'], 'invalid_request')
            command[-1] = str(raw)
            result = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(json.loads(result.stdout)['reason'], 'output_must_be_separate')
            self.assertEqual(result.stderr, '')


if __name__ == '__main__':
    unittest.main()
