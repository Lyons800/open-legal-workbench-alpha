"""Owned synthetic fixtures exercise actual ZIP/XML parsing, not mocked text."""

import io
import json
from pathlib import Path
import stat
import struct
import subprocess
import sys
import unittest
import warnings
import zipfile

from extract import (
    DOCX_MEDIA_TYPE,
    EXTRACTOR_ID,
    EXTRACTOR_VERSION,
    ExtractionError,
    MAX_INPUT_BYTES,
    MAX_TEXT_BYTES,
    extract_document,
)

NAMESPACE = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
CONTENT_TYPES = (
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Override PartName="/word/document.xml" '
    'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    "</Types>"
).encode()


def document(body: str) -> bytes:
    return f'<w:document xmlns:w="{NAMESPACE}"><w:body>{body}</w:body></w:document>'.encode()


def docx(xml: bytes | None = None, extra: list[tuple[str | zipfile.ZipInfo, bytes]] = ()) -> bytes:
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", CONTENT_TYPES)
        archive.writestr("word/document.xml", xml if xml is not None else document("<w:p/>"))
        for name, content in extra:
            archive.writestr(name, content)
    return output.getvalue()


class ExtractionTests(unittest.TestCase):
    def assert_error(self, code: str, data: bytes, media_type: str = DOCX_MEDIA_TYPE) -> None:
        with self.assertRaises(ExtractionError) as raised:
            extract_document(data, media_type)
        self.assertEqual(str(raised.exception), code)

    def test_plaintext_preserves_unicode_bom_tabs_and_composition(self) -> None:
        text = "\ufeffÉire: e\u0301 ≠ é\t😀\r\nsecond\rthird"
        result = extract_document(text.encode(), "text/plain")
        self.assertEqual(result["normalizedText"], "\ufeffÉire: e\u0301 ≠ é\t😀\nsecond\nthird")
        self.assertEqual(result["warnings"], [])
        self.assertEqual(result["extractorId"], EXTRACTOR_ID)
        self.assertEqual(result["extractorVersion"], EXTRACTOR_VERSION)

    def test_docx_paragraphs_tabs_and_breaks(self) -> None:
        xml = document(
            "<w:p><w:r><w:t>Éire 😀</w:t><w:tab/><w:t>30 days</w:t><w:br/>"
            "<w:t>line two</w:t></w:r></w:p><w:p/><w:p><w:r><w:t>End.</w:t></w:r></w:p>"
        )
        result = extract_document(docx(xml), DOCX_MEDIA_TYPE)
        self.assertEqual(result["normalizedText"], "Éire 😀\t30 days\nline two\n\nEnd.")
        self.assertIn("TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES", result["warnings"])

    def test_tables_and_tracked_changes_have_explicit_semantics(self) -> None:
        xml = document(
            "<w:p><w:r><w:t>Base </w:t></w:r>"
            "<w:del><w:r><w:delText>old</w:delText></w:r></w:del>"
            "<w:ins><w:r><w:t>new</w:t></w:r></w:ins>"
            "<w:moveFrom><w:r><w:t>moved away</w:t></w:r></w:moveFrom>"
            "<w:moveTo><w:r><w:t> here</w:t></w:r></w:moveTo></w:p>"
            "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc>"
            "<w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>"
        )
        result = extract_document(docx(xml), DOCX_MEDIA_TYPE)
        self.assertEqual(result["normalizedText"], "Base new here\nA\tB")
        self.assertIn("TABLES_FLATTENED_TO_TEXT_WITHOUT_LAYOUT", result["warnings"])
        self.assertIn(
            "TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED", result["warnings"]
        )

    def test_omitted_parts_and_external_relationships_are_reported(self) -> None:
        result = extract_document(
            docx(
                document("<w:p><w:r><w:t>Visible</w:t></w:r></w:p>"),
                [
                    ("word/comments.xml", b"<comments>Not imported</comments>"),
                    ("word/header1.xml", b"<header>Not imported</header>"),
                    ("word/footnotes.xml", b"<notes>Not imported</notes>"),
                    (
                        "word/_rels/document.xml.rels",
                        b'<Relationships><Relationship TargetMode="External" '
                        b'Target="https://invalid.example/never-fetched"/></Relationships>',
                    ),
                ],
            ),
            DOCX_MEDIA_TYPE,
        )
        self.assertEqual(result["normalizedText"], "Visible")
        for code in (
            "COMMENTS_OMITTED",
            "HEADERS_AND_FOOTERS_OMITTED",
            "FOOTNOTES_AND_ENDNOTES_OMITTED",
            "EXTERNAL_RELATIONSHIPS_NOT_FETCHED",
        ):
            self.assertIn(code, result["warnings"])

    def test_does_not_duplicate_alternate_content(self) -> None:
        xml = (
            f'<w:document xmlns:w="{NAMESPACE}" '
            'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
            '<w:body><w:p><mc:AlternateContent><mc:Choice Requires="x">'
            "<w:r><w:t>Choice</w:t></w:r></mc:Choice><mc:Fallback>"
            "<w:r><w:t>Fallback</w:t></w:r></mc:Fallback></mc:AlternateContent></w:p>"
            "</w:body></w:document>"
        ).encode()
        result = extract_document(docx(xml), DOCX_MEDIA_TYPE)
        self.assertEqual(result["normalizedText"], "Fallback")
        self.assertIn("ALTERNATE_CONTENT_FALLBACK_ONLY", result["warnings"])

    def test_rejects_binary_truncated_zip_and_wrong_content_type(self) -> None:
        self.assert_error("INVALID_DOCX", b"not a document")
        self.assert_error("INVALID_DOCX", docx()[:-8])
        self.assert_error("INVALID_DOCX", docx(b"<not-word/>"))
        output = io.BytesIO()
        with zipfile.ZipFile(output, "w") as archive:
            archive.writestr("word/document.xml", document("<w:p/>"))
        self.assert_error("INVALID_DOCX", output.getvalue())

    def test_rejects_non_utf8_and_binary_plaintext(self) -> None:
        self.assert_error("INVALID_UTF8", b"bad\xff", "text/plain")
        self.assert_error("INVALID_TEXT", b"binary\x00content", "text/plain")
        self.assert_error("INVALID_UTF8", docx(b"<bad>\xff</bad>"))

    def test_rejects_unsupported_empty_and_oversized_inputs(self) -> None:
        self.assert_error("UNSUPPORTED_MEDIA_TYPE", b"hi", "application/pdf")
        self.assert_error("EMPTY_INPUT", b"", "text/plain")
        self.assert_error("INPUT_TOO_LARGE", b"a" * (MAX_INPUT_BYTES + 1), "text/plain")
        self.assert_error("TEXT_TOO_LARGE", b"a" * (MAX_TEXT_BYTES + 1), "text/plain")

    def test_rejects_archive_paths_duplicates_and_symlinks(self) -> None:
        for path in (
            "../outside.xml", "/absolute.xml", "word\\outside.xml", "word//bad.xml", "word//"
        ):
            self.assert_error("UNSAFE_ARCHIVE_PATH", docx(extra=[(path, b"<x/>")]))
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            duplicate = docx(extra=[("word/document.xml", document("<w:p/>"))])
        self.assert_error("DUPLICATE_ARCHIVE_ENTRY", duplicate)
        self.assert_error("DUPLICATE_ARCHIVE_ENTRY", docx(extra=[("WORD/DOCUMENT.XML", b"<x/>")]))
        link = zipfile.ZipInfo("word/link")
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        self.assert_error("UNSAFE_ARCHIVE_ENTRY", docx(extra=[(link, b"/etc/passwd")]))

    def test_rejects_encrypted_entries_and_compression_bombs(self) -> None:
        encrypted = bytearray(docx())
        local = encrypted.index(b"PK\x03\x04")
        central = encrypted.index(b"PK\x01\x02")
        struct.pack_into("<H", encrypted, local + 6, 1)
        struct.pack_into("<H", encrypted, central + 8, 1)
        self.assert_error("ENCRYPTED_ARCHIVE", bytes(encrypted))
        self.assert_error("ARCHIVE_LIMIT", docx(extra=[("word/media/bomb.bin", b"a" * 300_000)]))
        self.assert_error(
            "ARCHIVE_LIMIT", docx(extra=[(f"word/part{i}.xml", b"<x/>") for i in range(256)])
        )

    def test_rejects_dtd_entities_and_complex_xml(self) -> None:
        xml = (
            '<!DOCTYPE document [<!ENTITY secret SYSTEM "file:///etc/passwd">]>'
            f'<w:document xmlns:w="{NAMESPACE}"><w:body><w:p><w:r>'
            "<w:t>&secret;</w:t></w:r></w:p></w:body></w:document>"
        ).encode()
        self.assert_error("UNSAFE_XML", docx(xml))
        self.assert_error("UNSAFE_XML", docx(extra=[("word/comments.xml", b"<!DOCTYPE x><x/>")]))
        self.assert_error(
            "XML_COMPLEXITY_LIMIT", docx(document("<w:sdt>" * 129 + "</w:sdt>" * 129))
        )

    def test_cli_protocol_and_safe_errors(self) -> None:
        script = Path(__file__).with_name("extract.py")
        success = subprocess.run(
            [sys.executable, "-I", "-B", str(script.resolve()), "text/plain"],
            input="Owned Éire 😀".encode(),
            capture_output=True,
            timeout=5,
            cwd="/",
            env={"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"},
            check=False,
        )
        self.assertEqual(success.returncode, 0, success.stderr)
        self.assertEqual(success.stderr, b"")
        self.assertEqual(json.loads(success.stdout)["normalizedText"], "Owned Éire 😀")
        failure = subprocess.run(
            [sys.executable, "-I", "-B", str(script.resolve()), DOCX_MEDIA_TYPE],
            input=b"CONFIDENTIAL SYNTHETIC MARKER not a zip",
            capture_output=True,
            timeout=5,
            check=False,
        )
        self.assertNotEqual(failure.returncode, 0)
        self.assertEqual(failure.stdout, b"")
        self.assertEqual(json.loads(failure.stderr), {"error": "INVALID_DOCX"})


if __name__ == "__main__":
    unittest.main()
