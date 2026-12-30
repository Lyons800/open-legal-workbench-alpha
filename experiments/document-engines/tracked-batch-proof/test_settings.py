"""Behavioral adversarial checks for exact source tracking-setting restoration."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from fixtures import fixture_bytes, package_bytes
from settings import PART, Refusal, base, restore_tracking_setting


def change(data, part, old, new):
    parts = base.read_package(data).parts
    assert old in parts[part]
    parts[part] = parts[part].replace(old, new, 1)
    return package_bytes(parts)


def enabled(data):
    parts = base.read_package(data).parts
    text = parts[PART]
    if b'<w:trackRevisions w:val="false"/>' in text:
        text = text.replace(b'<w:trackRevisions w:val="false"/>', b'<w:trackRevisions/>')
    elif b'<w:trackRevisions/>' not in text:
        text = text.replace(b'<w:zoom', b'<w:trackRevisions/><w:zoom', 1)
    parts[PART] = text
    return package_bytes(parts)


class SettingsTests(unittest.TestCase):
    def test_non_utf8_settings_and_bom_are_refused_before_byte_span_restoration(self):
        original = fixture_bytes('tracking-off')
        candidate = enabled(original)
        for codec in ('utf-16', 'utf-16-le', 'utf-16-be'):
            packages = []
            for data in (original, candidate):
                parts = base.read_package(data).parts
                parts[PART] = parts[PART].decode().replace('UTF-8', 'UTF-16').encode(codec)
                packages.append(package_bytes(parts))
            with self.subTest(codec=codec), self.assertRaisesRegex(Refusal, 'tracking_setting_profile_unsupported'):
                restore_tracking_setting(*packages)
        for prefix in (b'\xef\xbb\xbf',):
            parts = base.read_package(candidate).parts
            parts[PART] = prefix + parts[PART]
            with self.assertRaisesRegex(Refusal, 'tracking_setting_profile_unsupported'):
                restore_tracking_setting(original, package_bytes(parts))

    def test_absent_on_and_off_restore_exact_source_tree_without_changing_other_payloads(self):
        for kind in ('tracking-absent', 'tracking-on', 'tracking-off'):
            with self.subTest(kind=kind):
                original = fixture_bytes(kind)
                candidate = change(enabled(original), 'word/document.xml', b'30 days', b'60 days')
                derived, receipt = restore_tracking_setting(original, candidate)
                before, after, final = [base.read_package(v) for v in (original, candidate, derived)]
                self.assertEqual(base.xml_tree(before.roots[PART]), base.xml_tree(final.roots[PART]))
                self.assertNotEqual(before.parts['word/document.xml'], final.parts['word/document.xml'])
                self.assertEqual(after.parts['word/document.xml'], final.parts['word/document.xml'])
                self.assertEqual({k: v for k, v in after.parts.items() if k != PART},
                                 {k: v for k, v in final.parts.items() if k != PART})
                self.assertEqual(receipt['derivedCandidateSha256'], base.digest(derived))
                self.assertFalse(receipt['substantiveValidationPerformed'])

    def test_all_explicit_boolean_encodings_and_exact_source_subtree_bytes(self):
        original = fixture_bytes('tracking-off')
        for value in ('false', '0', 'off', 'true', '1', 'on'):
            with self.subTest(value=value):
                source = change(original, PART, b'<w:trackRevisions w:val="false"/>',
                                ('<w:trackRevisions w:val="' + value + '"></w:trackRevisions>').encode())
                candidate = change(source, PART,
                                   ('<w:trackRevisions w:val="' + value + '"></w:trackRevisions>').encode(),
                                   b'<w:trackRevisions />')
                derived, _ = restore_tracking_setting(source, candidate)
                self.assertEqual(base.read_package(derived).parts[PART], base.read_package(source).parts[PART])

    def test_settings_collateral_change_and_wrong_bare_setting_are_refused(self):
        original = fixture_bytes('tracking-absent')
        candidate = enabled(original)
        for changed in [
            change(candidate, PART, b'<w:zoom', b'<w:proofState w:spelling="clean"/><w:zoom'),
            change(candidate, PART, b'<w:trackRevisions/>', b'<w:trackRevisions w:val="true"/>'),
            change(candidate, PART, b'<w:trackRevisions/>', b'<w:trackRevisions w:val="false"/>'),
            change(candidate, PART, b'<w:trackRevisions/>', b'<w:trackRevisions><w:b/></w:trackRevisions>'),
            change(candidate, PART, b'<w:trackRevisions/>', b'<w:trackRevisions/><w:trackRevisions/>'),
        ]:
            with self.assertRaises(Refusal):
                restore_tracking_setting(original, changed)

    def test_protected_source_and_candidate_refuse(self):
        for kind in ('protected-on', 'protected-off'):
            with self.assertRaisesRegex(Refusal, 'protected_document_unsupported'):
                restore_tracking_setting(fixture_bytes(kind), enabled(fixture_bytes(kind)))
        original = fixture_bytes('tracking-absent')
        candidate = change(enabled(original), PART, b'<w:zoom', b'<w:documentProtection w:edit="readOnly"/><w:zoom')
        with self.assertRaisesRegex(Refusal, 'protected_document_unsupported'):
            restore_tracking_setting(original, candidate)

    def test_parser_ranges_ignore_tracking_strings_in_comments_and_preserve_other_markup(self):
        source = change(fixture_bytes('tracking-off'), PART, b'<w:zoom', b'<!-- <w:trackRevisions/> --><?proof keep?><w:zoom')
        candidate = enabled(source)
        derived, _ = restore_tracking_setting(source, candidate)
        self.assertEqual(base.read_package(source).parts[PART], base.read_package(derived).parts[PART])
        candidate = change(candidate, PART, b'<?proof keep?>', b'<?proof changed?>')
        with self.assertRaisesRegex(Refusal, 'outside_tracking_setting_changed'):
            restore_tracking_setting(source, candidate)

    def test_namespace_metadata_inventory_and_unrelated_payload_deltas_are_not_hidden(self):
        original = fixture_bytes('tracking-absent')
        raw = enabled(original)
        for part, old, new in [
            (PART, b'encoding="UTF-8"', b'encoding="utf-8"'),
            (PART, b'xmlns:w=', b'xmlns:extra="urn:unexpected" xmlns:w='),
        ]:
            with self.assertRaises(Refusal):
                restore_tracking_setting(original, change(raw, part, old, new))
        parts = base.read_package(raw).parts
        parts['word/styles.xml'] = parts['word/styles.xml'].replace(b'</w:styles>', b'<!-- collateral --></w:styles>')
        self.assertNotEqual(parts['word/styles.xml'], base.read_package(raw).parts['word/styles.xml'])
        candidate = package_bytes(parts)
        derived, _ = restore_tracking_setting(original, candidate)
        self.assertEqual(base.read_package(derived).parts['word/styles.xml'], parts['word/styles.xml'])

    def test_tracking_tail_change_and_unsupported_source_attributes_refuse(self):
        original = fixture_bytes('tracking-off')
        for source in [
            change(original, PART, b'w:val="false"', b'w:val="maybe"'),
            change(original, PART, b'w:val="false"', b'w:val="false" w:unknown="1"'),
        ]:
            with self.assertRaises(Refusal):
                restore_tracking_setting(source, enabled(original))
        raw = change(enabled(original), PART, b'<w:trackRevisions/>', b'<w:trackRevisions/> ')
        with self.assertRaisesRegex(Refusal, 'outside_tracking_setting_changed'):
            restore_tracking_setting(original, raw)

    def test_cli_exclusive_output_no_overwrite_and_no_document_text_disclosure(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original, candidate, output = [root / name for name in ('original.docx', 'candidate.docx', 'output.docx')]
            original.write_bytes(fixture_bytes('tracking-off'))
            candidate.write_bytes(enabled(original.read_bytes()))
            command = [sys.executable, str(Path(__file__).with_name('settings.py')), '--original', str(original),
                       '--candidate', str(candidate), '--output', str(output)]
            result = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['status'], 'derived')
            self.assertNotIn('Ordinary target', result.stdout)
            self.assertEqual(result.stderr, '')
            existing = output.read_bytes()
            repeated = subprocess.run(command, capture_output=True, text=True)
            self.assertEqual(repeated.returncode, 2)
            self.assertEqual(output.read_bytes(), existing)
            self.assertEqual(original.read_bytes(), fixture_bytes('tracking-off'))


if __name__ == '__main__':
    unittest.main()
