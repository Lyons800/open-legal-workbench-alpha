#!/usr/bin/env python3
"""Bounded text extraction. No files are extracted and no relationships are fetched."""

from __future__ import annotations

import io
import json
import re
import stat
import struct
import sys
import zipfile
from xml.etree.ElementTree import Element, TreeBuilder
from xml.parsers import expat

EXTRACTOR_ID = "open-legal-workbench-stdlib-text"
EXTRACTOR_VERSION = "1.0.0"
DOCX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MAX_INPUT_BYTES = 8 * 1024 * 1024
MAX_TEXT_BYTES = 2 * 1024 * 1024
MAX_ZIP_ENTRIES = 256
MAX_TOTAL_UNCOMPRESSED_BYTES = 16 * 1024 * 1024
MAX_XML_BYTES = 4 * 1024 * 1024
MAX_COMPRESSION_RATIO = 100
MAX_XML_DEPTH = 128
MAX_XML_NODES = 100_000
WORD_NAMESPACES = {
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "http://purl.oclc.org/ooxml/wordprocessingml/main",
}
CONTENT_TYPES_NAMESPACE = "http://schemas.openxmlformats.org/package/2006/content-types"
MAIN_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
MARKUP_COMPATIBILITY_NAMESPACE = "http://schemas.openxmlformats.org/markup-compatibility/2006"


class ExtractionError(Exception):
    """A safe error code: never include uploaded content or filenames."""


def configure_limits() -> None:
    if sys.platform != "linux":
        raise ExtractionError("UNSUPPORTED_PLATFORM")
    import resource

    try:
        for name, value in (
            (resource.RLIMIT_CPU, 3),
            (resource.RLIMIT_AS, 256 * 1024 * 1024),
            (resource.RLIMIT_CORE, 0),
            (resource.RLIMIT_FSIZE, 0),
        ):
            _, hard = resource.getrlimit(name)
            bound = value if hard == resource.RLIM_INFINITY else min(value, hard)
            resource.setrlimit(name, (bound, bound))
    except (OSError, ValueError) as error:
        raise ExtractionError("RESOURCE_LIMIT_UNAVAILABLE") from error


def strict_utf8(data: bytes) -> str:
    try:
        return data.decode("utf-8", errors="strict")
    except UnicodeDecodeError as error:
        raise ExtractionError("INVALID_UTF8") from error


def parse_xml(data: bytes) -> Element:
    if len(data) > MAX_XML_BYTES:
        raise ExtractionError("XML_TOO_LARGE")
    text = strict_utf8(data)
    builder = TreeBuilder()
    parser = expat.ParserCreate(namespace_separator="}")
    parser.SetParamEntityParsing(expat.XML_PARAM_ENTITY_PARSING_NEVER)
    depth = 0
    count = 0

    def tag(name: str) -> str:
        return "{" + name if "}" in name else name

    def start(name: str, attributes: dict[str, str]) -> None:
        nonlocal depth, count
        depth += 1
        count += 1
        if depth > MAX_XML_DEPTH or count > MAX_XML_NODES or len(attributes) > 128:
            raise ExtractionError("XML_COMPLEXITY_LIMIT")
        builder.start(tag(name), {tag(key): value for key, value in attributes.items()})

    def end(name: str) -> None:
        nonlocal depth
        builder.end(tag(name))
        depth -= 1

    def forbidden(*_arguments: object) -> None:
        raise ExtractionError("UNSAFE_XML")

    parser.StartElementHandler = start
    parser.EndElementHandler = end
    parser.CharacterDataHandler = builder.data
    parser.StartDoctypeDeclHandler = forbidden
    parser.EntityDeclHandler = forbidden
    parser.ExternalEntityRefHandler = forbidden
    try:
        # One bounded input avoids repeatedly reparsing an unfinished token.
        parser.Parse(text, True)
        return builder.close()
    except (expat.ExpatError, ValueError) as error:
        raise ExtractionError("INVALID_XML") from error


def preflight_zip(data: bytes) -> None:
    if not data.startswith(b"PK\x03\x04"):
        raise ExtractionError("INVALID_DOCX")
    offset = data.rfind(b"PK\x05\x06", max(0, len(data) - 65_557))
    if offset < 0 or len(data) - offset < 22:
        raise ExtractionError("INVALID_DOCX")
    _, disk, directory_disk, disk_count, count, size, start, comment_size = struct.unpack_from(
        "<4s4H2LH", data, offset
    )
    if (
        disk != 0
        or directory_disk != 0
        or disk_count != count
        or start + size != offset
        or offset + 22 + comment_size != len(data)
        or count == 0xFFFF
        or size == 0xFFFFFFFF
        or start == 0xFFFFFFFF
    ):
        raise ExtractionError("INVALID_DOCX")
    if count > MAX_ZIP_ENTRIES:
        raise ExtractionError("ARCHIVE_LIMIT")


def validate_entries(archive: zipfile.ZipFile) -> list[zipfile.ZipInfo]:
    entries = archive.infolist()
    if len(entries) > MAX_ZIP_ENTRIES:
        raise ExtractionError("ARCHIVE_LIMIT")
    seen: set[str] = set()
    total = 0
    for entry in entries:
        name = entry.orig_filename
        parts = (name[:-1] if name.endswith("/") else name).split("/")
        if (
            not name
            or name != entry.filename
            or name.startswith("/")
            or "\\" in name
            or ":" in name
            or any(part in ("", ".", "..") for part in parts)
            or any(ord(character) < 32 or ord(character) == 127 for character in name)
        ):
            raise ExtractionError("UNSAFE_ARCHIVE_PATH")
        if name.casefold() in seen:
            raise ExtractionError("DUPLICATE_ARCHIVE_ENTRY")
        seen.add(name.casefold())
        kind = stat.S_IFMT(entry.external_attr >> 16)
        if kind not in (0, stat.S_IFREG, stat.S_IFDIR):
            raise ExtractionError("UNSAFE_ARCHIVE_ENTRY")
        if entry.flag_bits & ((1 << 0) | (1 << 6) | (1 << 13)):
            raise ExtractionError("ENCRYPTED_ARCHIVE")
        if entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
            raise ExtractionError("UNSUPPORTED_COMPRESSION")
        total += entry.file_size
        if (
            total > MAX_TOTAL_UNCOMPRESSED_BYTES
            or entry.file_size > MAX_TOTAL_UNCOMPRESSED_BYTES
            or entry.file_size > max(entry.compress_size, 1) * MAX_COMPRESSION_RATIO
        ):
            raise ExtractionError("ARCHIVE_LIMIT")
        if name.casefold().endswith("vbaproject.bin"):
            raise ExtractionError("MACROS_NOT_SUPPORTED")
    return entries


def word_name(element: Element) -> str | None:
    if not element.tag.startswith("{"):
        return None
    namespace, name = element.tag[1:].split("}", 1)
    return name if namespace in WORD_NAMESPACES else None


def alternate_children(element: Element) -> list[Element]:
    if element.tag == "{" + MARKUP_COMPATIBILITY_NAMESPACE + "}AlternateContent":
        fallback = element.find("{" + MARKUP_COMPATIBILITY_NAMESPACE + "}Fallback")
        return list(fallback) if fallback is not None else []
    return list(element)


def paragraph_text(element: Element) -> str:
    result: list[str] = []

    def walk(node: Element) -> None:
        name = word_name(node)
        if name in ("del", "moveFrom"):
            return
        if name == "t":
            result.append(node.text or "")
        elif name == "tab":
            result.append("\t")
        elif name in ("br", "cr"):
            result.append("\n")
        elif name == "noBreakHyphen":
            result.append("\u2011")
        elif name == "softHyphen":
            result.append("\u00ad")
        else:
            for child in alternate_children(node):
                walk(child)

    walk(element)
    return "".join(result)


def block_text(element: Element) -> list[str]:
    result: list[str] = []
    for child in alternate_children(element):
        name = word_name(child)
        if name in ("del", "moveFrom"):
            continue
        if name == "p":
            result.append(paragraph_text(child))
        elif name == "tbl":
            for row in child:
                if word_name(row) == "tr":
                    result.append(
                        "\t".join(
                            "\n".join(block_text(cell))
                            for cell in row
                            if word_name(cell) == "tc"
                        )
                    )
        else:
            result.extend(block_text(child))
    return result


def extract_docx(data: bytes) -> tuple[str, list[str]]:
    preflight_zip(data)
    warnings = {"TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES"}
    try:
        with zipfile.ZipFile(io.BytesIO(data), "r", allowZip64=False) as archive:
            entries = validate_entries(archive)
            roots: dict[str, Element] = {}
            for entry in entries:
                if not entry.filename.endswith((".xml", ".rels")):
                    continue
                if entry.file_size > MAX_XML_BYTES:
                    raise ExtractionError("XML_TOO_LARGE")
                with archive.open(entry) as stream:
                    content = stream.read(MAX_XML_BYTES + 1)
                if len(content) != entry.file_size:
                    raise ExtractionError("INVALID_DOCX")
                root = parse_xml(content)
                if entry.filename in ("[Content_Types].xml", "word/document.xml"):
                    roots[entry.filename] = root
                if entry.filename.endswith(".rels") and any(
                    node.get("TargetMode") == "External" for node in root.iter()
                ):
                    warnings.add("EXTERNAL_RELATIONSHIPS_NOT_FETCHED")
            content_types = roots.get("[Content_Types].xml")
            document = roots.get("word/document.xml")
            if content_types is None or document is None or word_name(document) != "document":
                raise ExtractionError("INVALID_DOCX")
            if content_types.tag != "{" + CONTENT_TYPES_NAMESPACE + "}Types" or not any(
                node.get("PartName") == "/word/document.xml"
                and node.get("ContentType") == MAIN_CONTENT_TYPE
                for node in content_types
            ):
                raise ExtractionError("INVALID_DOCX")
            body = next((node for node in document if word_name(node) == "body"), None)
            if body is None:
                raise ExtractionError("INVALID_DOCX")
            names = {word_name(node) for node in document.iter()}
            paths = {entry.filename for entry in entries}
            if names & {"ins", "del", "moveFrom", "moveTo"}:
                warnings.add("TRACKED_CHANGES_PRESENT_INSERTIONS_INCLUDED_DELETIONS_OMITTED")
            if "tbl" in names:
                warnings.add("TABLES_FLATTENED_TO_TEXT_WITHOUT_LAYOUT")
            if names & {"commentReference", "commentRangeStart", "commentRangeEnd"} or any(
                path.startswith("word/comments") for path in paths
            ):
                warnings.add("COMMENTS_OMITTED")
            if any(re.fullmatch(r"word/(header|footer)[^/]*\.xml", path) for path in paths):
                warnings.add("HEADERS_AND_FOOTERS_OMITTED")
            if paths & {"word/footnotes.xml", "word/endnotes.xml"}:
                warnings.add("FOOTNOTES_AND_ENDNOTES_OMITTED")
            for detected, warning in (
                ({"fldChar", "fldSimple", "instrText"}, "FIELD_RESULTS_ONLY_NOT_RECALCULATED"),
                ({"numPr"}, "LIST_NUMBERING_NOT_RENDERED"),
                ({"drawing", "pict"}, "IMAGES_AND_DRAWINGS_NOT_RENDERED"),
                ({"txbxContent"}, "TEXT_BOXES_FLATTENED"),
                ({"vanish"}, "HIDDEN_TEXT_INCLUDED"),
                ({"altChunk"}, "ALTERNATIVE_DOCUMENT_PARTS_OMITTED"),
            ):
                if names & detected:
                    warnings.add(warning)
            if any(
                node.tag == "{" + MARKUP_COMPATIBILITY_NAMESPACE + "}AlternateContent"
                for node in document.iter()
            ):
                warnings.add("ALTERNATE_CONTENT_FALLBACK_ONLY")
            text = "\n".join(block_text(body))
            if not text:
                warnings.add("NO_TEXT_FOUND")
            return text, sorted(warnings)
    except (zipfile.BadZipFile, zipfile.LargeZipFile, KeyError, OSError, RuntimeError, EOFError) as error:
        raise ExtractionError("INVALID_DOCX") from error


def extract_document(data: bytes, media_type: str) -> dict[str, object]:
    if media_type not in (DOCX_MEDIA_TYPE, "text/plain"):
        raise ExtractionError("UNSUPPORTED_MEDIA_TYPE")
    if not data:
        raise ExtractionError("EMPTY_INPUT")
    if len(data) > MAX_INPUT_BYTES:
        raise ExtractionError("INPUT_TOO_LARGE")
    if media_type == "text/plain":
        text = strict_utf8(data)
        if any(ord(character) < 32 and character not in "\t\n\r" for character in text):
            raise ExtractionError("INVALID_TEXT")
        text = text.replace("\r\n", "\n").replace("\r", "\n")
        warnings: list[str] = []
    else:
        text, warnings = extract_docx(data)
    if len(text.encode("utf-8")) > MAX_TEXT_BYTES:
        raise ExtractionError("TEXT_TOO_LARGE")
    return {
        "normalizedText": text,
        "warnings": warnings,
        "extractorId": EXTRACTOR_ID,
        "extractorVersion": EXTRACTOR_VERSION,
    }


def main() -> int:
    try:
        configure_limits()
        if len(sys.argv) != 2:
            raise ExtractionError("UNSUPPORTED_MEDIA_TYPE")
        data = sys.stdin.buffer.read(MAX_INPUT_BYTES + 1)
        result = extract_document(data, sys.argv[1])
        sys.stdout.write(json.dumps(result, ensure_ascii=False, separators=(",", ":")) + "\n")
        return 0
    except ExtractionError as error:
        sys.stderr.write(json.dumps({"error": str(error)}) + "\n")
        return 1
    except (MemoryError, RecursionError):
        sys.stderr.write('{"error":"RESOURCE_LIMIT"}\n')
        return 1
    except Exception:
        # No traceback or uploaded text crosses the error boundary.
        sys.stderr.write('{"error":"EXTRACTION_FAILED"}\n')
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
