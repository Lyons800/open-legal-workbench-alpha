"""Owned synthetic archive controls for the read-only provenance profile."""
import copy
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest

from inspect_binding import inspect_binding, extract
from test_extract import docx as extraction_docx, document, NAMESPACE

ROOT_RELS = b'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'


def docx(xml, extra=()):
    return extraction_docx(xml, [('_rels/.rels', ROOT_RELS), *extra])


def paragraph(text):
    return '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>'


class BindingTests(unittest.TestCase):
    def inspect(self, body, start, end, extra=()):
        data = docx(document(body), extra)
        frozen = copy.deepcopy(data)
        result = inspect_binding(data, start, end)
        self.assertEqual(data, frozen)
        self.assertEqual(result['inputSha256'], hashlib.sha256(data).hexdigest())
        self.assertEqual(result['extraction'], extract.extract_document(data, extract.DOCX_MEDIA_TYPE))
        self.assertEqual(result['profileSha256'], 'c49e995a15f7ff4ac74a91c6cbfa9dfc4a86bfc58bbe0a3ab0bb2980b1e6a1ea')
        return result['selection']

    def test_repeated_unicode_paragraph_maps_second_actual_node_not_first_match(self):
        text = '\ufeffÉire 👩🏽‍⚖️ e\u0301'
        size = len(text.encode())
        selected = self.inspect(paragraph(text) * 2, size + 1, size * 2 + 1)
        self.assertEqual(selected['status'], 'resolved')
        self.assertEqual(selected['paragraphText'], text)
        self.assertEqual(selected['target']['path'][-1]['sameNameIndex'], 2)
        self.assertEqual(selected['target']['paragraphStartByte'], size + 1)
        self.assertEqual(selected['target']['startByte'], 0)
        self.assertEqual(selected['target']['endByte'], size)

    def test_utf8_split_and_invalid_ranges_refused(self):
        data = docx(document(paragraph('Éire')))
        for start, end in [(1, 3), (0, 1), (-1, 2), (0, 99), (2, 2), (True, 3)]:
            with self.subTest(start=start, end=end), self.assertRaises(extract.ExtractionError):
                inspect_binding(data, start, end)

    def test_generated_separators_never_gain_node_authority(self):
        for start, end in [(3, 4), (2, 5)]:
            self.assertEqual(self.inspect(paragraph('One') + paragraph('Two'), start, end),
                             {'status': 'unsupported', 'reason': 'generated_boundary'})

    def test_table_and_wrapped_paragraphs_are_reproduced_but_unsupported(self):
        table = '<w:tbl><w:tr><w:tc>' + paragraph('Cell') + '</w:tc></w:tr></w:tbl>'
        for body in [table, '<w:sdt><w:sdtContent>' + paragraph('Cell') + '</w:sdtContent></w:sdt>']:
            self.assertEqual(self.inspect(body, 0, 4), {'status': 'unsupported', 'reason': 'unsupported_target'})
        # Table text contributes real offsets even when a later ordinary paragraph resolves.
        selected = self.inspect(table + paragraph('Cell'), 5, 9)
        self.assertEqual(selected['target']['paragraphStartByte'], 5)
        self.assertEqual(selected['target']['path'][-1]['sameNameIndex'], 1)

    def test_accepted_revision_view_reproduces_but_does_not_flatten_target_structure(self):
        body = '<w:p><w:del><w:r><w:delText>Old</w:delText></w:r></w:del><w:ins><w:r><w:t>New</w:t></w:r></w:ins></w:p>'
        self.assertEqual(self.inspect(body, 0, 3), {'status': 'unsupported', 'reason': 'unsupported_target'})
        selected = self.inspect(body + paragraph('New'), 4, 7)
        self.assertEqual(selected['target']['path'][-1]['sameNameIndex'], 2)

    def test_comments_pi_format_fields_tabs_and_ambiguous_structure_refused(self):
        for body in [
            '<w:p><!-- note --><w:r><w:t>Text</w:t></w:r></w:p>',
            '<w:p><?owned note?><w:r><w:t>Text</w:t></w:r></w:p>',
            '<w:p><w:pPr/><w:r><w:t>Text</w:t></w:r></w:p>',
            '<w:p><w:r><w:rPr/><w:t>Text</w:t></w:r></w:p>',
            '<w:p><w:r><w:t>Te</w:t></w:r><w:r><w:t>xt</w:t></w:r></w:p>',
            '<w:p>\n<w:r><w:t>Text</w:t></w:r></w:p>',
            '<w:p><w:r><w:t>Text</w:t><w:tab/></w:r></w:p>',
        ]:
            with self.subTest(body=body):
                self.assertEqual(self.inspect(body, 0, 4), {'status': 'unsupported', 'reason': 'unsupported_target'})

    def test_namespace_prefix_independent_node_digest_and_space_attribute(self):
        first = self.inspect(paragraph('Text'), 0, 4)
        data = docx(document(paragraph('Text')).replace(b'w:', b'x:').replace(b'xmlns:w=', b'xmlns:x='))
        second = inspect_binding(data, 0, 4)['selection']
        self.assertEqual(first['target'], second['target'])
        body = '<w:p><w:r><w:t xml:space="preserve"> Text </w:t></w:r></w:p>'
        self.assertEqual(self.inspect(body, 1, 5)['status'], 'resolved')
        self.assertEqual(self.inspect(paragraph(' Text '), 1, 5)['status'], 'unsupported')

    def test_protection_even_explicit_false_is_unsupported_without_edit_attempt(self):
        for enforcement in ['', ' w:enforcement="0"', ' w:enforcement="1"']:
            settings = f'<w:settings xmlns:w="{NAMESPACE}"><w:documentProtection{enforcement}/></w:settings>'.encode()
            self.assertEqual(self.inspect(paragraph('Text'), 0, 4, [('word/settings.xml', settings)]),
                             {'status': 'unsupported', 'reason': 'protected_document'})

    def test_main_part_must_be_declared_unique_internal_and_content_type_unambiguous(self):
        main = document(paragraph('Text'))
        wrong_main = ROOT_RELS.replace(b'Target="word/document.xml"', b'Target="word/alternate.dat"')
        external = ROOT_RELS.replace(b'Target="word/document.xml"', b'Target="word/document.xml" TargetMode="External"')
        duplicate = ROOT_RELS.replace(b'</Relationships>', ROOT_RELS.split(b'>', 1)[1].replace(b'rId1', b'rId2'))
        repeated_id = ROOT_RELS.replace(b'</Relationships>', b'<Relationship Id="rId1" Type="other" Target="other"/></Relationships>')
        for rels in [None, wrong_main, external, duplicate, repeated_id]:
            extra = [] if rels is None else [('_rels/.rels', rels)]
            source = extraction_docx(main, extra)
            self.assertEqual(inspect_binding(source, 0, 4)['selection'],
                             {'status': 'unsupported', 'reason': 'unsupported_target'})
        # A second Override for the same target must not be hidden by the legacy extractor's any().
        from test_extract import CONTENT_TYPES
        import io
        import zipfile
        output = io.BytesIO()
        with zipfile.ZipFile(io.BytesIO(docx(main))) as source, zipfile.ZipFile(output, 'w') as changed:
            for info in source.infolist():
                value = source.read(info.filename)
                if info.filename == '[Content_Types].xml':
                    value = CONTENT_TYPES.replace(b'</Types>', b'<Override PartName="/word/document.xml" ContentType="other"/></Types>')
                changed.writestr(info, value)
        self.assertEqual(inspect_binding(output.getvalue(), 0, 4)['selection']['status'], 'unsupported')

    def test_cli_isolated_success_and_safe_error_no_raw_source(self):
        parser = str(Path(__file__).with_name('inspect_binding.py'))
        completed = subprocess.run([sys.executable, '-I', '-B', parser, '0', '4'],
                                   input=docx(document(paragraph('Text'))), capture_output=True, timeout=6)
        self.assertEqual(completed.returncode, 0, completed.stderr)
        self.assertEqual(json.loads(completed.stdout)['selection']['status'], 'resolved')
        for data in [b'PRIVATE INVALID ARCHIVE', docx(document(paragraph('Text')).replace(b'<w:body>', b'<!DOCTYPE body><w:body>'))]:
            failed = subprocess.run([sys.executable, '-I', '-B', parser, '0', '4'], input=data, capture_output=True, timeout=6)
            self.assertEqual(failed.returncode, 1)
            self.assertEqual(failed.stdout, b'')
            self.assertNotIn(b'PRIVATE', failed.stderr)
            self.assertEqual(set(json.loads(failed.stderr)), {'error'})


if __name__ == '__main__':
    unittest.main()
