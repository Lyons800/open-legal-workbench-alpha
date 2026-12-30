"""Owned synthetic controls: round-trip inventory checks never assert actual Word acceptance."""
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import warnings
from zipfile import ZipFile, ZIP_DEFLATED

import roundtrip

FIXTURES = roundtrip.ROOT / 'experiments/document-engines/fixtures'


def fixture(name='38-combined'):
    return (FIXTURES / (name + '.docx')).read_bytes()


def parts(data):
    with ZipFile(io.BytesIO(data)) as archive:
        return {entry.filename: archive.read(entry) for entry in archive.infolist()}


def package(values):
    output = io.BytesIO()
    with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
        for name, value in sorted(values.items()):
            archive.writestr(name, value)
    return output.getvalue()


def change(data, name, old, new):
    values = parts(data)
    assert old.encode() in values[name]
    values[name] = values[name].replace(old.encode(), new.encode())
    return package(values)


class RoundtripAudit(unittest.TestCase):
    def test_same_bytes_have_equal_required_inventories_but_no_preservation_or_word_claim(self):
        data = fixture()
        result = roundtrip.audit(data, data)
        self.assertTrue(result['safePackageValid'])
        self.assertTrue(result['requiredInventoriesEqual'])
        self.assertEqual(result['partChanges'], {'added': [], 'removed': [], 'changed': []})
        self.assertEqual(result['relationshipChanges'], [])
        self.assertEqual(result['storyParts'], ['/word/comments.xml', '/word/document.xml',
                                              '/word/endnotes.xml', '/word/footer1.xml',
                                              '/word/footnotes.xml', '/word/header1.xml'])
        self.assertEqual(result['candidateSha256'], result['roundtripSha256'])
        self.assertFalse(result['wordAcceptance'])
        self.assertFalse(result['openXmlSchemaValidated'])
        self.assertNotIn('semanticPreservation', result)
        serialized = json.dumps(result)
        self.assertNotIn('SYNTHETIC', serialized)
        self.assertNotIn('Inherited', serialized)
        self.assertNotIn(str(FIXTURES), serialized)

    def test_story_parts_are_actual_candidate_word_roots_including_glossary(self):
        data = fixture('01-plain')
        values = parts(data)
        values['word/glossary/document.xml'] = (
            '<w:glossaryDocument xmlns:w="' + roundtrip.W + '"><w:docParts/></w:glossaryDocument>').encode()
        values['word/not-a-word-story.xml'] = b'<document xmlns="urn:owned:other"/>'
        source = package(values)
        result = roundtrip.audit(source, source)
        self.assertEqual(result['storyParts'], ['/word/document.xml', '/word/glossary/document.xml'])
        # The list binds the submitted candidate, never a replacement's newer story set.
        saved = dict(values)
        saved['word/header-extra.xml'] = ('<w:hdr xmlns:w="' + roundtrip.W + '"/>').encode()
        result = roundtrip.audit(source, package(saved))
        self.assertEqual(result['storyParts'], ['/word/document.xml', '/word/glossary/document.xml'])
        self.assertFalse(result['requiredInventoriesEqual'])

    def test_prefix_attribute_order_and_declaration_normalization_are_safe(self):
        data = fixture()
        values = parts(data)
        for name in values:
            if name.endswith('.xml'):
                values[name] = values[name].replace(b'xmlns:w=', b'xmlns:x=').replace(b'w:', b'x:')
                values[name] = values[name].replace(b'encoding="UTF-8"', b'encoding="utf-8"')
        values['word/document.xml'] = values['word/document.xml'].replace(
            b'x:author="Synthetic Reviewer Alice" x:date="2026-01-01T00:00:00Z"',
            b'x:date="2026-01-01T00:00:00Z" x:author="Synthetic Reviewer Alice"')
        result = roundtrip.audit(data, package(values))
        self.assertNotEqual(result['candidateSha256'], result['roundtripSha256'])
        self.assertTrue(result['requiredInventoriesEqual'])
        self.assertEqual(result['partChanges']['changed'], [])

    def test_paragraph_rsid_is_reported_without_becoming_a_text_change(self):
        data = fixture('01-plain')
        saved = change(data, 'word/document.xml', '<w:p>', '<w:p w:rsidR="AABBCCDD">')
        result = roundtrip.audit(data, saved)
        self.assertTrue(result['storyTextEqual'])
        self.assertTrue(result['requiredInventoriesEqual'])
        self.assertEqual([item['part'] for item in result['partChanges']['changed']], ['/word/document.xml'])

    def test_formatting_change_is_retained_for_human_inspection_not_waived_as_word_acceptance(self):
        data = fixture()
        for part, old, new in [
            ('word/styles.xml', 'Liberation Serif', 'Different Face'),
            ('word/numbering.xml', 'w:numFmt w:val="decimal"', 'w:numFmt w:val="upperRoman"'),
            ('word/settings.xml', '<w:zoom', '<w:documentProtection w:edit="readOnly" w:enforcement="1"/><w:zoom'),
        ]:
            with self.subTest(part=part):
                result = roundtrip.audit(data, change(data, part, old, new))
                self.assertTrue(result['requiredInventoriesEqual'])
                self.assertEqual([item['part'] for item in result['partChanges']['changed']], ['/' + part])
                self.assertNotIn('semanticPreservation', result)
                self.assertFalse(result['wordAcceptance'])

    def test_markup_compatibility_prefix_rebinding_is_reported(self):
        for attribute, value in [('Ignorable', 'w14'), ('MustUnderstand', 'w14'),
                                 ('ProcessContent', 'w14:owned'),
                                 ('PreserveAttributes', 'w14:owned'),
                                 ('PreserveElements', 'w14:owned')]:
            with self.subTest(attribute=attribute):
                source = change(fixture('01-plain'), 'word/document.xml', '<w:document ',
                                '<w:document xmlns:mc="' + roundtrip.MC +
                                '" xmlns:w14="urn:owned:original" mc:' + attribute + '="' + value + '" ')
                saved = change(source, 'word/document.xml', 'urn:owned:original', 'urn:owned:rebound')
                result = roundtrip.audit(source, saved)
                self.assertEqual([item['part'] for item in result['partChanges']['changed']], ['/word/document.xml'])
                self.assertFalse(result['wordAcceptance'])

    def test_nested_shadowed_qname_and_choice_requires_bind_local_scope(self):
        data = change(fixture('01-plain'), 'word/document.xml', '<w:document ',
                      '<w:document xmlns:mc="' + roundtrip.MC +
                      '" xmlns:xsi="' + roundtrip.XSI + '" xmlns:owned="urn:owned:outer" ')
        for fragment in [
            '<w:p xmlns:owned="urn:owned:inner" xsi:type="owned:Contract"/>',
            '<mc:AlternateContent><mc:Choice xmlns:owned="urn:owned:inner" Requires="owned"/></mc:AlternateContent>',
            '<w:p xmlns:owned="urn:owned:inner" mc:ProcessContent="owned:child"/>',
        ]:
            with self.subTest(fragment=fragment):
                source = change(data, 'word/document.xml', '</w:body>', fragment + '</w:body>')
                saved = change(source, 'word/document.xml', 'urn:owned:inner', 'urn:owned:changed')
                result = roundtrip.audit(source, saved)
                self.assertEqual([item['part'] for item in result['partChanges']['changed']], ['/word/document.xml'])
                self.assertTrue(result['mainTextEqual'])
                self.assertFalse(result['wordAcceptance'])

    def test_non_main_story_changes_fail_even_when_normalized_main_text_is_unchanged(self):
        data = fixture()
        for name, old in [('word/header1.xml', 'SYNTHETIC HEADER'),
                          ('word/footer1.xml', 'SYNTHETIC FOOTER'),
                          ('word/footnotes.xml', 'Original synthetic footnote'),
                          ('word/endnotes.xml', 'Original synthetic endnote'),
                          ('word/comments.xml', 'Original inherited comment')]:
            with self.subTest(name=name):
                result = roundtrip.audit(data, change(data, name, old, 'Changed story wording'))
                self.assertTrue(result['mainTextEqual'])
                self.assertFalse(result['storyTextEqual'])
                self.assertFalse(result['requiredInventoriesEqual'])

    def test_inherited_revision_metadata_and_deleted_text_are_preserved_independently(self):
        data = fixture('20-reviewer-revisions')
        for old, new in [('w:id="1001"', 'w:id="9001"'),
                         ('Synthetic Reviewer Bob', 'Different reviewer'),
                         ('2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z'),
                         ('Inherited deleted wording', 'Different deleted wording')]:
            with self.subTest(old=old):
                result = roundtrip.audit(data, change(data, 'word/document.xml', old, new))
                self.assertTrue(result['mainTextEqual'])
                self.assertFalse(result['reviewInventoryEqual'])
                self.assertFalse(result['requiredInventoriesEqual'])

    def test_comment_anchor_and_comment_identity_changes_fail(self):
        data = fixture('16-one-comment')
        for name, old, new in [('word/document.xml', '<w:commentRangeStart w:id="10"/>', ''),
                               ('word/comments.xml', 'w:id="10"', 'w:id="11"')]:
            with self.subTest(name=name):
                result = roundtrip.audit(data, change(data, name, old, new))
                self.assertFalse(result['reviewInventoryEqual'])
                self.assertFalse(result['requiredInventoriesEqual'])

    def test_field_instructions_and_note_identities_cannot_hide_behind_cached_text(self):
        data = fixture()
        saved = change(data, 'word/document.xml', ' REF synthetic_bookmark ', ' REF wrong_bookmark ')
        result = roundtrip.audit(data, saved)
        self.assertTrue(result['mainTextEqual'])
        self.assertFalse(result['storyTextEqual'])
        self.assertFalse(result['requiredInventoriesEqual'])
        saved = change(data, 'word/footnotes.xml', 'w:id="1"', 'w:id="2"')
        self.assertFalse(roundtrip.audit(data, saved)['requiredInventoriesEqual'])

    def test_math_story_text_cannot_hide_behind_main_normalization(self):
        data = fixture('32-math')
        saved = change(data, 'word/document.xml', 'x + y = z', 'x + y = different')
        result = roundtrip.audit(data, saved)
        self.assertTrue(result['mainTextEqual'])
        self.assertFalse(result['storyTextEqual'])
        self.assertFalse(result['requiredInventoriesEqual'])

    def test_external_relationship_changes_are_hashed_without_fetch_or_url_disclosure(self):
        data = fixture('25-external-hyperlink')
        saved = change(data, 'word/_rels/document.xml.rels',
                       'https://example.invalid/synthetic-fixture', 'https://other.invalid/private-path')
        result = roundtrip.audit(data, saved)
        self.assertTrue(result['mainTextEqual'])
        self.assertFalse(result['requiredInventoriesEqual'])
        self.assertEqual(len(result['relationshipChanges']), 1)
        self.assertNotIn('https:', json.dumps(result))
        self.assertNotIn('private-path', json.dumps(result))

    def test_binary_changes_and_part_inventory_changes_fail(self):
        data = fixture('31-image')
        values = parts(data)
        values['word/media/pixel.png'] += b'changed'
        result = roundtrip.audit(data, package(values))
        self.assertFalse(result['binaryPartsEqual'])
        self.assertFalse(result['requiredInventoriesEqual'])
        values = parts(data)
        values['word/extra.xml'] = b'<extra/>'
        result = roundtrip.audit(data, package(values))
        self.assertEqual(result['partChanges']['added'][0]['part'], '/word/extra.xml')
        self.assertFalse(result['requiredInventoriesEqual'])
        removed = parts(data)
        removed.pop('word/settings.xml')
        # Also remove its type and relationship so the package remains safely closed.
        removed['[Content_Types].xml'] = removed['[Content_Types].xml'].replace(
            b'<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>', b'')
        removed['word/_rels/document.xml.rels'] = removed['word/_rels/document.xml.rels'].replace(
            ('<Relationship Id="rSettings" Type="' + roundtrip.R + '/settings" Target="settings.xml"/>').encode(), b'')
        self.assertFalse(roundtrip.audit(data, package(removed))['requiredInventoriesEqual'])

    def test_unsafe_archive_and_xml_are_refused(self):
        data = fixture('01-plain')
        values = parts(data)
        malformed = []
        traversal = dict(values)
        traversal['../outside.xml'] = b'<outside/>'
        malformed.append(package(traversal))
        dangling = dict(values)
        dangling.pop('word/styles.xml')
        malformed.append(package(dangling))
        for replacement in [b'<!DOCTYPE a [<!ENTITY value "unsafe">]><a>&value;</a>',
                            b'<unclosed>', b'<!DOCTYPE a SYSTEM "https://example.invalid"><a/>']:
            changed = dict(values)
            changed['word/document.xml'] = replacement
            malformed.append(package(changed))
        duplicate = io.BytesIO()
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', UserWarning)
            with ZipFile(duplicate, 'w', ZIP_DEFLATED) as archive:
                for name, value in values.items():
                    archive.writestr(name, value)
                archive.writestr('word/document.xml', values['word/document.xml'])
        malformed.append(duplicate.getvalue())
        encrypted = bytearray(data)
        for signature, flag_offset in [(b'PK\x03\x04', 6), (b'PK\x01\x02', 8)]:
            offset = encrypted.find(signature)
            encrypted[offset + flag_offset] |= 1
        malformed.append(bytes(encrypted))
        for value in malformed:
            with self.subTest(sha256=roundtrip.digest(value)):
                with self.assertRaises(roundtrip.Refusal):
                    roundtrip.audit(data, value)

    def test_explicit_input_part_xml_and_total_bounds_refuse(self):
        data = fixture('01-plain')
        for name, bound in [('MAX_INPUT', len(data) - 1), ('MAX_PARTS', 1),
                            ('MAX_TOTAL', 10), ('MAX_XML', 10), ('MAX_NODES', 1)]:
            with self.subTest(bound=name), patch.object(roundtrip, name, bound):
                with self.assertRaises(roundtrip.Refusal):
                    roundtrip.audit(data, data)

    def test_cli_errors_are_generic_and_copies_remain_unchanged(self):
        data = fixture('01-plain')
        with tempfile.TemporaryDirectory(prefix='owned-word-audit-') as directory:
            original = Path(directory) / 'private-original.docx'
            saved = Path(directory) / 'private-saved.docx'
            original.write_bytes(data)
            saved.write_bytes(data)
            command = [sys.executable, str(Path(roundtrip.__file__)), str(original), str(saved)]
            result = subprocess.run(command, check=False, capture_output=True)
            self.assertEqual(result.returncode, 0)
            self.assertTrue(json.loads(result.stdout)['requiredInventoriesEqual'])
            self.assertEqual(original.read_bytes(), data)
            self.assertEqual(saved.read_bytes(), data)
            saved.write_bytes(b'PRIVATE SOURCE TEXT')
            result = subprocess.run(command, check=False, capture_output=True)
            self.assertEqual(result.returncode, 1)
            self.assertEqual(json.loads(result.stdout), {
                'schemaVersion': 1, 'status': 'refused', 'reason': 'roundtrip_audit_refused',
                'wordAcceptance': False, 'openXmlSchemaValidated': False})
            self.assertEqual(result.stderr, b'')
            self.assertNotIn(directory.encode(), result.stdout)
            self.assertNotIn(b'PRIVATE SOURCE', result.stdout)


if __name__ == '__main__':
    unittest.main()
