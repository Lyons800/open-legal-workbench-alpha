#!/usr/bin/env python3
"""Write an owned synthetic DOCX to stdout; no external/client template is used."""

import io
import sys
import zipfile

content_types = (
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    '<Override PartName="/word/document.xml" '
    'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    "</Types>"
)
relationships = (
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" '
    'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
    'Target="word/document.xml"/></Relationships>'
)
document = (
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    "<w:body><w:p><w:r><w:t>SYNTHETIC EXAMPLE — no legal advice</w:t></w:r></w:p>"
    "<w:p><w:r><w:t>Éire Example Ltd requires 30 days’ notice. 😀</w:t></w:r></w:p>"
    "<w:p><w:r><w:t>This document is authored only for extraction tests.</w:t></w:r></w:p>"
    "</w:body></w:document>"
)
output = io.BytesIO()
with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
    for name, text in (
        ("[Content_Types].xml", content_types),
        ("_rels/.rels", relationships),
        ("word/document.xml", document),
    ):
        info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        info.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(info, text.encode("utf-8"))
sys.stdout.buffer.write(output.getvalue())
