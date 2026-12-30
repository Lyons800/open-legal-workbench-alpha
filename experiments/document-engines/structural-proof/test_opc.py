"""Behavioral controls for exact-node projection and independent package delta validation."""
import copy
import io
import unittest
import uuid
import warnings
from unittest.mock import patch
from zipfile import ZipFile, ZIP_DEFLATED
from fixtures import fixture_bytes, package_bytes, REPEATED
from opc import (Refusal, W, R, inspect, read_package, verify_anchor, validate_delta,
                 replacement_text, parse_xml, walk_paths, node_digest, digest, canonical)

VERSION = str(uuid.UUID('10000000-0000-4000-8000-000000000001'))


def parts(data):
    with ZipFile(io.BytesIO(data)) as archive:
        return {entry.filename: archive.read(entry) for entry in archive.infolist()}


def change(data, part, old, new, occurrence=None):
    package = parts(data)
    value = package[part]
    old, new = old.encode(), new.encode()
    if occurrence is None:
        value = value.replace(old, new)
    else:
        chunks = value.split(old)
        assert occurrence < len(chunks) - 1
        value = old.join(chunks[:occurrence + 1]) + new + old.join(chunks[occurrence + 1:])
    package[part] = value
    return package_bytes(package)


class ExactPackageProof(unittest.TestCase):
    def setUp(self):
        self.data = fixture_bytes('repeated-body')
        self.projection = inspect(self.data, VERSION)
        self.repeated = [a for a in self.projection['anchors'] if a['text'] == REPEATED]
        self.anchor = self.repeated[1]
        self.expected = REPEATED.replace('30 days', '60 days')
        # A handcrafted validator control, NOT an engine-produced or releasable candidate.
        self.control = change(self.data, 'word/document.xml', REPEATED, self.expected, 1)

    def refusal(self, code, operation):
        with self.assertRaisesRegex(Refusal, '^' + code + '$'):
            operation()

    def test_duplicate_literals_have_distinct_version_bound_paths_and_ids(self):
        self.assertEqual(len(self.repeated), 2)
        self.assertNotEqual(self.repeated[0]['path'], self.anchor['path'])
        self.assertNotEqual(self.repeated[0]['anchorId'], self.anchor['anchorId'])
        self.assertEqual(self.repeated[0]['textSha256'], self.anchor['textSha256'])
        self.assertEqual(self.repeated[0]['nodeSha256'], self.anchor['nodeSha256'])
        self.assertEqual(inspect(self.data, VERSION), self.projection)
        self.assertNotEqual(inspect(self.data, str(uuid.uuid4()))['anchors'][0]['anchorId'], self.projection['anchors'][0]['anchorId'])
        package = read_package(self.data)
        for anchor in self.repeated:
            verify_anchor(package, self.projection, anchor)

    def test_repeated_cells_and_parts_remain_distinct_locators(self):
        for kind in ['repeated-cells', 'repeated-stories']:
            projection = inspect(fixture_bytes(kind), VERSION)
            repeated = [a for a in projection['anchors'] if a['text'] == REPEATED]
            self.assertEqual(len(repeated), 2)
            self.assertNotEqual(repeated[0]['anchorId'], repeated[1]['anchorId'])
            self.assertNotEqual((repeated[0]['partUri'], repeated[0]['path']), (repeated[1]['partUri'], repeated[1]['path']))

    def test_validator_accepts_only_the_named_second_occurrence_control(self):
        result = validate_delta(self.data, self.control, self.projection, self.anchor, self.expected)
        self.assertEqual(result['status'], 'passed')
        self.assertNotEqual(result['inputSha256'], result['outputSha256'])
        first = verify_anchor(read_package(self.control), inspect(self.control, VERSION), inspect(self.control, VERSION)['anchors'][1])
        self.assertIsNotNone(first)
        self.assertEqual(self.data, fixture_bytes('repeated-body'))
        self.refusal('candidate_text_mismatch', lambda: validate_delta(self.data, change(self.data, 'word/document.xml', REPEATED, self.expected, 0), self.projection, self.anchor, self.expected))
        self.refusal('outside_target_changed', lambda: validate_delta(self.data, change(self.data, 'word/document.xml', REPEATED, self.expected), self.projection, self.anchor, self.expected))

    def test_binary_version_projection_hash_and_text_are_exact_preconditions(self):
        for mutate, code in [
            (lambda p, a: p.update(inputSha256='f' * 64), 'stale_binary'),
            (lambda p, a: p.update(projectionSha256='f' * 64), 'stale_projection'),
            (lambda p, a: p.update(inputVersionId=str(uuid.uuid4())), 'target_mismatch'),
            (lambda p, a: a.update(text=a['text'] + ' '), 'target_mismatch'),
            (lambda p, a: a.update(nodeSha256='f' * 64), 'target_mismatch'),
            (lambda p, a: a.update(partUri='/word/missing.xml'), 'missing_part'),
            (lambda p, a: a['path'][-1].update(index=900), 'missing_target'),
        ]:
            projection, anchor = copy.deepcopy(self.projection), copy.deepcopy(self.anchor)
            mutate(projection, anchor)
            self.refusal(code, lambda: verify_anchor(read_package(self.data), projection, anchor))

    def test_utf8_range_is_within_structural_block_not_extraction_offsets(self):
        text = 'Café é 🧾: notice is 30 days.'
        start = text.encode().index(b'30 days')
        self.assertNotEqual(start, text.index('30 days'))
        self.assertEqual(replacement_text(text, start, start + 7, '30 days', '60 days'), text.replace('30 days', '60 days'))
        self.assertEqual(replacement_text(text, start, start + 7, '30 days', ''), text.replace('30 days', ''))
        self.refusal('invalid_text', lambda: replacement_text(text, 4, 5, 'é', 'e'))
        self.refusal('ambiguous_range', lambda: replacement_text('aaa', 0, 2, 'aa', 'x'))
        self.refusal('target_mismatch', lambda: replacement_text(text, start, start + 7, '60 days', '90 days'))
        self.refusal('invalid_text', lambda: replacement_text(text, start, start + 7, '30 days', '\ud800'))

    def test_all_other_parts_and_relationship_metadata_are_compared(self):
        for part, old, new in [
            ('word/settings.xml', '<w:zoom', '<w:trackRevisions/><w:zoom'),
            ('word/styles.xml', 'Liberation Serif', 'Different face'),
            ('word/_rels/document.xml.rels', 'styles.xml', './styles.xml'),
            ('[Content_Types].xml', 'application/xml', 'text/xml'),
            ('word/document.xml', 'An unchanged neighbour.', 'Changed neighbour.'),
        ]:
            candidate = change(self.control, part, old, new)
            self.refusal('outside_target_changed', lambda: validate_delta(self.data, candidate, self.projection, self.anchor, self.expected))
        extra = parts(self.control)
        extra['word/new.xml'] = b'<new/>'
        self.refusal('part_inventory_changed', lambda: validate_delta(self.data, package_bytes(extra), self.projection, self.anchor, self.expected))

    def test_no_undeclared_engine_attribute_or_namespace_waiver(self):
        candidate = change(self.control, 'word/document.xml', '<w:body>', '<w:body unknown="id">')
        self.refusal('outside_target_changed', lambda: validate_delta(self.data, candidate, self.projection, self.anchor, self.expected))
        candidate = change(self.control, 'word/document.xml', 'xmlns:r="' + R + '"', 'xmlns:r="urn:different-prefix-meaning"')
        self.refusal('namespace_declarations_changed', lambda: validate_delta(self.data, candidate, self.projection, self.anchor, self.expected))

    def test_target_tail_comments_and_processing_instructions_are_not_removed(self):
        old = REPEATED + '</w:t></w:r></w:p>'
        candidate = change(self.control, 'word/document.xml', self.expected + '</w:t></w:r></w:p>', self.expected + '</w:t></w:r></w:p>collateral')
        self.refusal('outside_target_changed', lambda: validate_delta(self.data, candidate, self.projection, self.anchor, self.expected))
        for addition in ['<!-- changed comment -->', '<?owned changed?>']:
            candidate = change(self.control, 'word/document.xml', '<w:sectPr>', addition + '<w:sectPr>')
            self.refusal('outside_target_changed', lambda: validate_delta(self.data, candidate, self.projection, self.anchor, self.expected))
        self.assertIn(old.encode(), parts(self.data)['word/document.xml'])

    def test_unsafe_xml_and_archive_aliases_are_refused(self):
        self.refusal('unsafe_xml', lambda: parse_xml(b'<!DOCTYPE x [<!ENTITY y "value">]><x>&y;</x>'))
        for name in ['../escape.xml', 'word/%64ocument.xml', 'word/./document.xml', 'word\\evil.xml']:
            package = parts(self.data)
            package[name] = b'<test/>'
            self.refusal('unsafe_archive', lambda: read_package(package_bytes(package)))
        output = io.BytesIO()
        with warnings.catch_warnings(), ZipFile(output, 'w', ZIP_DEFLATED) as archive:
            warnings.simplefilter('ignore', UserWarning)
            for name, data in parts(self.data).items():
                archive.writestr(name, data)
            archive.writestr('word/document.xml', b'<duplicate/>')
        self.refusal('unsafe_archive', lambda: read_package(output.getvalue()))

    def test_limits_include_comment_and_processing_instruction_nodes(self):
        with patch('opc.MAX_NODES', 10):
            for child in [b'<x/>', b'<!-- value -->', b'<?owned value?>']:
                self.refusal('xml_complexity_limit', lambda: parse_xml(b'<root>' + child * 11 + b'</root>'))
        long_text = 'a' * 65537
        data = change(self.data, 'word/document.xml', REPEATED, long_text)
        self.assertEqual([e['reason'] for e in inspect(data, VERSION)['excluded']], ['block_text_limit', 'block_text_limit'])

    def test_protected_tracking_and_unreferenced_story_parts_are_not_editable(self):
        protected = change(self.data, 'word/settings.xml', '<w:zoom', '<w:documentProtection w:edit="trackedChanges" w:enforcement="1"/><w:zoom')
        projection = inspect(protected, VERSION)
        self.refusal('protected_document_unsupported', lambda: validate_delta(protected, protected, projection, projection['anchors'][0], projection['anchors'][0]['text']))
        orphan = parts(self.data)
        orphan['word/orphan.xml'] = ('<w:hdr xmlns:w="' + W + '"><w:p><w:r><w:t>Orphan</w:t></w:r></w:p></w:hdr>').encode()
        self.assertFalse(any(a['text'] == 'Orphan' for a in inspect(package_bytes(orphan), VERSION)['anchors']))

    def test_forged_orphan_binding_and_malformed_break_leaves_are_refused(self):
        orphan = parts(self.data)
        orphan['word/orphan.xml'] = ('<w:hdr xmlns:w="' + W + '"><w:p><w:r><w:t>Orphan</w:t></w:r></w:p></w:hdr>').encode()
        package = read_package(package_bytes(orphan))
        projection = inspect(package_bytes(orphan), VERSION)
        node, path = next((node, path) for node, path in walk_paths(package.roots['word/orphan.xml']) if node.tag == '{' + W + '}p')
        locator = {'partUri': '/word/orphan.xml', 'path': path}
        anchor = {**locator, 'text': 'Orphan', 'textSha256': digest(b'Orphan'), 'nodeSha256': node_digest(node),
                  'anchorId': str(uuid.uuid5(uuid.UUID(VERSION), package.input_sha256 + ':' + digest(canonical(locator))))}
        self.refusal('unsupported_target', lambda: verify_anchor(package, projection, anchor))
        for leaf in ['<w:tab><w:t>Hidden</w:t></w:tab>', '<w:br>Hidden</w:br>', '<w:cr><w:t>Hidden</w:t></w:cr>', '<w:br w:type="page"/>']:
            data = change(self.data, 'word/document.xml', '<w:r><w:t xml:space="preserve">' + REPEATED,
                          '<w:r>' + leaf + '<w:t xml:space="preserve">' + REPEATED)
            self.assertEqual(len(inspect(data, VERSION)['excluded']), 2)

    def test_generic_xml_whitespace_and_document_level_nodes_are_preserved(self):
        original_parts = parts(self.data)
        original_parts['customXml/meaning.xml'] = b'<x xml:space="preserve"> <y/> </x>'
        original = package_bytes(original_parts)
        projection = inspect(original, VERSION)
        anchor = next(a for a in projection['anchors'] if a['path'] == self.anchor['path'])
        control = change(original, 'word/document.xml', REPEATED, self.expected, 1)
        validate_delta(original, control, projection, anchor, self.expected)
        candidate = change(control, 'customXml/meaning.xml', '> <y', '>  <y')
        self.refusal('outside_target_changed', lambda: validate_delta(original, candidate, projection, anchor, self.expected))
        comment_parts = parts(original)
        comment_parts['customXml/meaning.xml'] = b'<!-- first --><!-- second --><x/>'
        comment_original = package_bytes(comment_parts)
        comment_projection = inspect(comment_original, VERSION)
        comment_anchor = next(a for a in comment_projection['anchors'] if a['path'] == self.anchor['path'])
        comment_control = change(comment_original, 'word/document.xml', REPEATED, self.expected, 1)
        moved = change(comment_control, 'customXml/meaning.xml', '<!-- first --><!-- second --><x/>', '<!-- first --><x/><!-- second -->')
        self.refusal('xml_document_metadata_changed', lambda: validate_delta(comment_original, moved, comment_projection, comment_anchor, self.expected))
        for part in ['word/document.xml', 'customXml/meaning.xml']:
            for suffix in ['<!-- changed -->', '<?owned changed?>']:
                candidate_parts = parts(control)
                candidate_parts[part] += suffix.encode()
                self.refusal('xml_document_metadata_changed', lambda: validate_delta(original, package_bytes(candidate_parts), projection, anchor, self.expected))

    def test_dangling_and_duplicate_relationships_are_refused(self):
        self.refusal('dangling_relationship', lambda: read_package(change(self.data, 'word/_rels/document.xml.rels', 'styles.xml', 'missing.xml')))
        self.refusal('invalid_relationships', lambda: read_package(change(self.data, 'word/_rels/document.xml.rels', 'Id="rSettings"', 'Id="rStyles"')))
        self.refusal('missing_main', lambda: read_package(change(self.data, '_rels/.rels', R + '/officeDocument', R + '/different')))

    def test_unsupported_ancestor_and_property_revisions_cannot_supply_anchors(self):
        for wrapper in ['del', 'moveFrom', 'sdt', 'txbxContent']:
            block = '<w:p><w:r><w:t xml:space="preserve">' + REPEATED + '</w:t></w:r></w:p>'
            data = change(self.data, 'word/document.xml', block, '<w:' + wrapper + '>' + block + '</w:' + wrapper + '>')
            projection = inspect(data, VERSION)
            self.assertEqual(len(projection['excluded']), 2)
            self.assertFalse(any(a['text'] == REPEATED for a in projection['anchors']))
            forged = copy.deepcopy(self.anchor)
            forged['path'].insert(-1, {'namespace': W, 'localName': wrapper, 'index': 1})
            self.refusal('unsupported_target', lambda: verify_anchor(read_package(data), projection, forged))
        for revision in ['rPrChange', 'pPrChange']:
            data = change(self.data, 'word/document.xml', '<w:r><w:t xml:space="preserve">' + REPEATED,
                          '<w:r><w:rPr><w:' + revision + '/></w:rPr><w:t xml:space="preserve">' + REPEATED)
            projection = inspect(data, VERSION)
            self.assertEqual(len(projection['excluded']), 2)

    def test_complex_target_content_is_excluded_not_flattened(self):
        for wrapper in ['fldSimple', 'ins', 'hyperlink', 'sdt']:
            changed = change(self.data, 'word/document.xml', '<w:r><w:t xml:space="preserve">' + REPEATED, '<w:' + wrapper + '><w:r><w:t xml:space="preserve">' + REPEATED)
            changed = change(changed, 'word/document.xml', REPEATED + '</w:t></w:r>', REPEATED + '</w:t></w:r></w:' + wrapper + '>')
            projection = inspect(changed, VERSION)
            self.assertEqual(len(projection['excluded']), 2)
            self.assertFalse(any(a['text'] == REPEATED for a in projection['anchors']))


if __name__ == '__main__':
    unittest.main()
