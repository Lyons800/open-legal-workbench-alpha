"""Adversarial controls use owned synthetic bytes, never engine-produced candidates."""
import copy
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import uuid
from zipfile import ZipFile

from validation import (Refusal, W, opc, validate_literal_edit,
                        validate_literal_edit_space_preserve, validate_noop)

_FIXTURE_PATH = Path(__file__).resolve().parent.parent / 'structural-proof' / 'fixtures.py'
_SPEC = importlib.util.spec_from_file_location('_saved_candidate_owned_fixtures', _FIXTURE_PATH)
assert _SPEC is not None and _SPEC.loader is not None
fixtures = importlib.util.module_from_spec(_SPEC)
# The unchanged owned fixture generator imports its sibling validator. Keep that
# temporary import binding local to loading it, without replacing another suite's module.
_PREVIOUS_OPC = sys.modules.get('opc')
try:
    sys.modules['opc'] = opc
    _SPEC.loader.exec_module(fixtures)
finally:
    if _PREVIOUS_OPC is None:
        del sys.modules['opc']
    else:
        sys.modules['opc'] = _PREVIOUS_OPC
VERSION = str(uuid.UUID('20000000-0000-4000-8000-000000000001'))


def parts(data):
    with ZipFile(io.BytesIO(data)) as archive:
        return {entry.filename: archive.read(entry) for entry in archive.infolist()}


def change(data, part, old, new, occurrence=None):
    values = parts(data)
    old, new = old.encode(), new.encode()
    if occurrence is None:
        values[part] = values[part].replace(old, new)
    else:
        chunks = values[part].split(old)
        assert occurrence < len(chunks) - 1
        values[part] = old.join(chunks[:occurrence + 1]) + new + old.join(chunks[occurrence + 1:])
    return fixtures.package_bytes(values)


class SavedCandidateControls(unittest.TestCase):
    def setUp(self):
        self.original = fixtures.fixture_bytes('unicode-split-runs')
        self.projection = opc.inspect(self.original, VERSION)
        self.anchor = next(a for a in self.projection['anchors'] if '30 days' in a['text'])
        self.start = self.anchor['text'].encode().index(b'30 days')
        self.end = self.start + len(b'30 days')
        self.candidate = change(self.original, 'word/document.xml', '>30 days<', '>60 days<')

    def refused(self, code, operation):
        with self.assertRaisesRegex(Refusal, '^' + code + '$'):
            operation()

    def validate(self, candidate=None, original=None, projection=None, anchor=None,
                 start=None, end=None, replacement='60 days'):
        return validate_literal_edit(self.original if original is None else original,
                                     self.candidate if candidate is None else candidate,
                                     self.projection if projection is None else projection,
                                     self.anchor if anchor is None else anchor,
                                     self.start if start is None else start,
                                     self.end if end is None else end, replacement)

    def test_noop_has_no_target_exemption_and_all_four_owned_sources_pass(self):
        for kind in ['repeated-body', 'repeated-cells', 'repeated-stories', 'unicode-split-runs']:
            data = fixtures.fixture_bytes(kind)
            result = validate_noop(data, data)
            self.assertTrue(result['wholePackageCompared'])
            self.assertEqual(result['inputSha256'], result['outputSha256'])
        self.refused('package_content_changed', lambda: validate_noop(self.original, self.candidate))
        for part, old, new in [
            ('word/settings.xml', '<w:zoom', '<w:trackRevisions/><w:zoom'),
            ('word/styles.xml', 'Liberation Serif', 'Another face'),
            ('word/_rels/document.xml.rels', 'styles.xml', './styles.xml'),
            ('word/document.xml', '<w:b/>', '<w:i/>'),
        ]:
            self.refused('package_content_changed', lambda: validate_noop(self.original, change(self.original, part, old, new)))

    def test_exact_literal_edit_preserves_bold_replacement_and_original_bytes(self):
        result = self.validate()
        self.assertTrue(result['intraTargetFormattingVerified'])
        self.assertFalse(result['wordCompatibilityVerified'])
        self.assertNotEqual(result['inputSha256'], result['outputSha256'])
        self.assertEqual(self.original, fixtures.fixture_bytes('unicode-split-runs'))
        self.assertNotIn('60 days', json.dumps(result))

    def test_literal_edit_refuses_an_unchanged_selected_literal(self):
        self.refused('no_op_replacement', lambda: self.validate(self.original, replacement='30 days'))

    def test_format_removal_property_swap_prefix_change_and_run_split_are_refused(self):
        for old, new in [
            ('<w:rPr><w:b/></w:rPr>', ''),
            ('<w:b/>', '<w:i/>'),
            ('<w:t xml:space="preserve">Café', '<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Café'),
            ('<w:t>60 days</w:t>', '<w:t>60 </w:t><w:t>days</w:t>'),
            ('<w:t>60 days</w:t>', '<w:t xml:space="preserve">60 days</w:t>'),
        ]:
            candidate = change(self.candidate, 'word/document.xml', old, new)
            self.refused('intra_target_changed', lambda: self.validate(candidate))
        candidate = change(self.candidate, 'word/document.xml', 'Café', 'Cafe')
        self.refused('candidate_text_mismatch', lambda: self.validate(candidate))

    def test_paragraph_properties_and_run_attributes_stay_exact(self):
        original = change(self.original, 'word/document.xml', '<w:p><w:r><w:t xml:space="preserve">Café',
                          '<w:p w:rsidR="00000001"><w:pPr><w:jc w:val="left"/></w:pPr><w:r><w:t xml:space="preserve">Café')
        projection = opc.inspect(original, VERSION)
        anchor = next(a for a in projection['anchors'] if '30 days' in a['text'])
        candidate = change(original, 'word/document.xml', '>30 days<', '>60 days<')
        self.validate(candidate, original, projection, anchor)
        for old, new in [('w:val="left"', 'w:val="right"'), ('w:rsidR="00000001"', 'w:rsidR="00000002"')]:
            self.refused('intra_target_changed', lambda: self.validate(change(candidate, 'word/document.xml', old, new), original, projection, anchor))

    def test_cross_run_selection_retains_prefix_suffix_and_first_run_format(self):
        # The selected range crosses the bold middle run and the unformatted final run.
        end = len(self.anchor['text'].encode())
        candidate = change(self.original, 'word/document.xml', '>30 days<', '>60 days!<')
        candidate = change(candidate, 'word/document.xml', '<w:t>.</w:t>', '<w:t></w:t>')
        self.validate(candidate, end=end, replacement='60 days!')
        collapsed = change(candidate, 'word/document.xml', '</w:r><w:r><w:t></w:t>', '<w:t></w:t>')
        self.refused('intra_target_changed', lambda: self.validate(collapsed, end=end, replacement='60 days!'))

    def test_exact_coordinates_select_repeated_literal_without_retargeting(self):
        original = fixtures.fixture_bytes('repeated-body')
        projection = opc.inspect(original, VERSION)
        anchors = [a for a in projection['anchors'] if a['text'] == fixtures.REPEATED]
        anchor = anchors[1]
        start = anchor['text'].encode().index(b'30 days')
        replacement = fixtures.REPEATED.replace('30 days', '60 days')
        correct = change(original, 'word/document.xml', fixtures.REPEATED, replacement, 1)
        validate_literal_edit(original, correct, projection, anchor, start, start + 7, '60 days')
        wrong = change(original, 'word/document.xml', fixtures.REPEATED, replacement, 0)
        self.refused('candidate_text_mismatch', lambda: validate_literal_edit(original, wrong, projection, anchor, start, start + 7, '60 days'))
        collateral = change(original, 'word/document.xml', fixtures.REPEATED, replacement)
        self.refused('outside_target_changed', lambda: validate_literal_edit(original, collateral, projection, anchor, start, start + 7, '60 days'))

    def test_utf8_boundaries_invalid_text_range_and_stale_identity_are_refused(self):
        for start, end, code in [(4, 5, 'invalid_text'), (True, self.end, 'invalid_range'),
                                 (-1, self.end, 'invalid_range'), (self.start, 100000, 'invalid_range')]:
            self.refused(code, lambda: self.validate(start=start, end=end))
        for replacement in ['\ud800', '\x00', '\x01']:
            self.refused('invalid_text', lambda: self.validate(replacement=replacement))
        stale = copy.deepcopy(self.projection)
        stale['inputSha256'] = 'f' * 64
        self.refused('stale_binary', lambda: self.validate(projection=stale))
        stale_anchor = copy.deepcopy(self.anchor)
        stale_anchor['nodeSha256'] = 'f' * 64
        self.refused('target_mismatch', lambda: self.validate(anchor=stale_anchor))

    def test_unknown_markup_parts_and_property_children_are_refused(self):
        for addition in ['<w:tab/>', '<unknown/>', '<!-- source -->', '<w:hyperlink/>']:
            original = change(self.original, 'word/document.xml', '<w:t>30 days</w:t>', addition + '<w:t>30 days</w:t>')
            projection = opc.inspect(original, VERSION)
            if not any('30 days' in a['text'] for a in projection['anchors']):
                self.assertTrue(any(e['reason'] == 'unsupported_target' for e in projection['excluded']))
                continue  # Existing source projection itself excludes these carriers.
            anchor = next(a for a in projection['anchors'] if '30 days' in a['text'])
            candidate = change(original, 'word/document.xml', '>30 days<', '>60 days<')
            self.refused('unsupported_target', lambda: self.validate(candidate, original, projection, anchor))
        for formatting in ['<w:unknown/>', '<w:b><w:i/></w:b>', '<x:b xmlns:x="urn:unknown"/>']:
            original = change(self.original, 'word/document.xml', '<w:b/>', formatting)
            projection = opc.inspect(original, VERSION)
            anchor = next(a for a in projection['anchors'] if '30 days' in a['text'])
            candidate = change(original, 'word/document.xml', '>30 days<', '>60 days<')
            self.refused('unsupported_target', lambda: self.validate(candidate, original, projection, anchor))
        values = parts(self.candidate)
        values['word/new.xml'] = b'<new/>'
        self.refused('part_inventory_changed', lambda: self.validate(fixtures.package_bytes(values)))

    def test_generic_xml_binary_parts_document_metadata_and_namespaces_have_no_waiver(self):
        values = parts(self.original)
        values['customXml/meaning.xml'] = b'<x xml:space="preserve"> <y/> </x>'
        values['customXml/opaque.bin'] = b'\x00\x01\x02'
        values['[Content_Types].xml'] = values['[Content_Types].xml'].replace(b'</Types>', b'<Default Extension="bin" ContentType="application/octet-stream"/></Types>')
        original = fixtures.package_bytes(values)
        projection = opc.inspect(original, VERSION)
        anchor = next(a for a in projection['anchors'] if '30 days' in a['text'])
        candidate = change(original, 'word/document.xml', '>30 days<', '>60 days<')
        self.validate(candidate, original, projection, anchor)
        for part, old, new, code in [
            ('customXml/meaning.xml', '> <y', '>  <y', 'outside_target_changed'),
            ('customXml/meaning.xml', '</x>', '</x><!-- changed -->', 'xml_document_metadata_changed'),
            ('word/document.xml', 'xmlns:r="' + opc.R + '"', 'xmlns:r="urn:changed"', 'namespace_declarations_changed'),
        ]:
            self.refused(code, lambda: self.validate(change(candidate, part, old, new), original, projection, anchor))
        altered = parts(candidate)
        altered['customXml/opaque.bin'] = b'\x00\x01\x03'
        self.refused('outside_target_changed', lambda: self.validate(fixtures.package_bytes(altered), original, projection, anchor))

    def test_cli_emits_only_bounded_safe_report_and_fixed_refusal(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, candidate, request = root / 'original.docx', root / 'candidate.docx', root / 'request.json'
            source.write_bytes(self.original)
            candidate.write_bytes(self.candidate)
            request.write_text(json.dumps({'operation': 'literal-edit', 'projection': self.projection,
                                          'anchor': self.anchor, 'start': self.start, 'end': self.end,
                                          'replacement': '60 days'}))
            command = [sys.executable, str(Path(__file__).with_name('validation.py')),
                       '--original', str(source), '--candidate', str(candidate), '--request', str(request)]
            result = subprocess.run(command, check=False, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['status'], 'passed')
            self.assertNotIn('60 days', result.stdout)
            self.assertNotIn(directory, result.stdout)
            request.write_text(json.dumps({'operation': 'literal-edit', 'replacement': 'SECRET SENTINEL'}))
            result = subprocess.run(command, check=False, capture_output=True, text=True)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(json.loads(result.stdout), {'schemaVersion': 1, 'status': 'refused', 'reason': 'invalid_request'})
            self.assertEqual(result.stderr, '')


class TouchedLeafSpacePreserveControls(unittest.TestCase):
    def setUp(self):
        self.original = fixtures.fixture_bytes('unicode-split-runs')
        self.projection = opc.inspect(self.original, VERSION)
        self.anchor = next(a for a in self.projection['anchors'] if '30 days' in a['text'])
        self.start = self.anchor['text'].encode().index(b'30 days')
        self.end = self.start + 2
        self.v1_candidate = change(self.original, 'word/document.xml', '>30 days<', '>60 days<')
        self.candidate = change(self.v1_candidate, 'word/document.xml', '<w:t>60 days</w:t>',
                                '<w:t xml:space="preserve">60 days</w:t>')

    def validate(self, candidate=None, original=None, start=None, end=None, replacement='60'):
        original = self.original if original is None else original
        projection = opc.inspect(original, VERSION)
        anchor = next(a for a in projection['anchors'] if '30 days' in a['text'])
        start = anchor['text'].encode().index(b'30') if start is None else start
        return validate_literal_edit_space_preserve(original, self.candidate if candidate is None else candidate,
                                                     projection, anchor, start, start + 2 if end is None else end,
                                                     replacement)

    def refused(self, code, operation):
        with self.assertRaisesRegex(Refusal, '^' + code + '$'):
            operation()

    def test_v2_requires_touched_attribute_while_v1_retains_exact_original_policy(self):
        report = self.validate()
        self.assertEqual(report['validator'], 'literal-touched-leaf-space-preserve-v2')
        self.assertTrue(report['intraTargetFormattingVerified'])
        self.assertFalse(report['wordCompatibilityVerified'])
        self.refused('intra_target_changed', lambda: self.validate(self.v1_candidate))
        self.assertEqual(validate_literal_edit(self.original, self.v1_candidate, self.projection,
                                               self.anchor, self.start, self.end, '60')['status'], 'passed')
        self.refused('intra_target_changed', lambda: validate_literal_edit(self.original, self.candidate,
                     self.projection, self.anchor, self.start, self.end, '60'))

    def test_untouched_leaf_attribute_changes_and_unknown_attributes_are_not_waived(self):
        for replacement in ['<w:t xml:space="preserve">.</w:t>', '<w:t xml:space="default">.</w:t>']:
            candidate = change(self.candidate, 'word/document.xml', '<w:t>.</w:t>', replacement)
            self.refused('intra_target_changed', lambda: self.validate(candidate))
        candidate = change(self.candidate, 'word/document.xml', '<w:t>.</w:t>', '<w:t unknown="attribute">.</w:t>')
        self.refused('unsupported_target', lambda: self.validate(candidate))
        candidate = change(self.candidate, 'word/document.xml', 'xml:space="preserve">60', 'xml:space="default">60')
        self.refused('intra_target_changed', lambda: self.validate(candidate))

    def test_bold_loss_run_split_coalescing_and_collateral_delta_still_refuse(self):
        for old, new in [
            ('<w:rPr><w:b/></w:rPr>', ''),
            ('<w:b/>', '<w:i/>'),
            ('<w:t xml:space="preserve">60 days</w:t>', '<w:t xml:space="preserve">60 </w:t><w:t xml:space="preserve">days</w:t>'),
            ('</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">60 days', '60 days'),
        ]:
            candidate = change(self.candidate, 'word/document.xml', old, new)
            self.refused('intra_target_changed', lambda: self.validate(candidate))
        candidate = change(self.candidate, 'word/document.xml', 'An unchanged neighbour.', 'Changed neighbour.')
        self.refused('outside_target_changed', lambda: self.validate(candidate))

    def test_ambiguous_original_edge_whitespace_default_and_unknown_policy_refuse(self):
        for original_leaf, code in [
            ('<w:t> 30 days</w:t>', 'unsupported_source_whitespace'),
            ('<w:t>30 days </w:t>', 'unsupported_source_whitespace'),
            ('<w:t xml:space="default">30 days</w:t>', 'unsupported_source_whitespace'),
            ('<w:t xml:space="mystery">30 days</w:t>', 'unsupported_target'),
        ]:
            original = change(self.original, 'word/document.xml', '<w:t>30 days</w:t>', original_leaf)
            self.refused(code, lambda: self.validate(original=original))

    def test_original_preserved_edge_whitespace_has_explicit_semantics(self):
        original = change(self.original, 'word/document.xml', '<w:t>30 days</w:t>',
                          '<w:t xml:space="preserve"> 30 days </w:t>')
        candidate = change(original, 'word/document.xml', '> 30 days <', '> 60 days <')
        self.assertEqual(self.validate(candidate, original)['status'], 'passed')

    def test_cross_run_and_deletion_apply_policy_only_to_intersected_leaves(self):
        for needle, replacement in [('is 30', 'is **60** "days"'), ('30', '')]:
            start = self.anchor['text'].encode().index(needle.encode())
            end = start + len(needle.encode())
            candidate = self.original
            if needle == 'is 30':
                candidate = change(candidate, 'word/document.xml', 'notice is </w:t>',
                                   'notice is **60** "days"</w:t>')
            candidate = change(candidate, 'word/document.xml', '<w:t>30 days</w:t>',
                               '<w:t xml:space="preserve"> days</w:t>')
            self.assertEqual(self.validate(candidate, start=start, end=end, replacement=replacement)['status'], 'passed')
            self.refused('intra_target_changed', lambda: self.validate(change(candidate, 'word/document.xml',
                         'xml:space="preserve"> days', '> days'), start=start, end=end, replacement=replacement))

    def test_v2_still_refuses_noop_replacement_and_utf8_scalar_splits(self):
        self.refused('no_op_replacement', lambda: self.validate(self.original, replacement='30'))
        self.refused('invalid_text', lambda: self.validate(start=4, end=5))

    def test_cli_selects_separately_versioned_v2_operation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original, candidate, request = root / 'original.docx', root / 'candidate.docx', root / 'request.json'
            original.write_bytes(self.original)
            candidate.write_bytes(self.candidate)
            request.write_text(json.dumps({'operation': 'literal-edit-space-preserve',
                                          'projection': self.projection, 'anchor': self.anchor,
                                          'start': self.start, 'end': self.end, 'replacement': '60'}))
            command = [sys.executable, str(Path(__file__).with_name('validation.py')),
                       '--original', str(original), '--candidate', str(candidate), '--request', str(request)]
            result = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['validator'], 'literal-touched-leaf-space-preserve-v2')
            self.assertNotIn('60 days', result.stdout)
            self.assertEqual(result.stderr, '')


if __name__ == '__main__':
    unittest.main()
