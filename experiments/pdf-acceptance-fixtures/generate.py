"""Authored acceptance controls. No client data, downloaded PDF or embedded font program.

ReportLab creates the PDF objects; the exact-input-size control adds an inert comment before
the classic xref and updates startxref. AES controls use an explicitly separate authoring tool.
Frozen output hashes, rather than a claim of deterministic encryption, identify every input.
"""

from __future__ import annotations

import hashlib
import importlib.metadata
import io
import json
import re
from datetime import datetime, timezone
from pathlib import Path

from reportlab.lib import colors
from reportlab.pdfbase import pdfdoc
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter


ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT / "pdfs"
VERSIONS = {name: importlib.metadata.version(name) for name in ("reportlab", "pypdf", "cryptography")}
assert VERSIONS == {"reportlab": "4.4.9", "pypdf": "6.10.0", "cryptography": "50.0.2"}
PAGE = (600, 800)
MIB = 1024 * 1024
records: list[dict] = []


def document(draw) -> bytes:
    stream = io.BytesIO()
    pdf = canvas.Canvas(stream, pagesize=PAGE, pageCompression=0, invariant=1, pdfVersion=(1, 7))
    pdf.setTitle("Open Legal Workbench - owned synthetic acceptance control")
    pdf.setAuthor("Open Legal Workbench - synthetic fixture author")
    pdf.setSubject("Authored test data; not a client document or legal-quality reference")
    pdf.setFont("Helvetica", 12)
    draw(pdf)
    pdf.save()
    return stream.getvalue()


def heading(pdf, title: str):
    pdf.setFillColor(colors.HexColor("#162a3b"))
    pdf.setFont("Helvetica-Bold", 18)
    pdf.drawString(40, 752, title)
    pdf.setFont("Helvetica", 11)
    pdf.setFillColor(colors.black)
    pdf.drawString(40, 726, "Owned synthetic acceptance control. No real client information.")
    pdf.setFont("Helvetica", 9)
    pdf.drawString(40, 30, "Open Legal Workbench | author-created fixture | 600 x 800 pt")
    pdf.setFont("Helvetica", 12)


def appearance(pdf, subtype: str, rect, content: bytes, contents: str):
    width, height = rect[2] - rect[0], rect[3] - rect[1]
    form = pdfdoc.PDFStream(
        pdfdoc.PDFDictionary({
            "Type": pdfdoc.PDFName("XObject"), "Subtype": pdfdoc.PDFName("Form"),
            "FormType": 1, "BBox": pdfdoc.PDFArray([0, 0, width, height]),
            "Resources": pdfdoc.PDFDictionary({}),
        }), content,
    )
    annotation = pdfdoc.PDFDictionary({
        "Type": pdfdoc.PDFName("Annot"), "Subtype": pdfdoc.PDFName(subtype),
        "Rect": pdfdoc.PDFArray(rect), "F": 4,
        "NM": pdfdoc.PDFString("owned-" + subtype.lower()),
        "Contents": pdfdoc.PDFString(contents),
        "AP": pdfdoc.PDFDictionary({"N": pdf._doc.Reference(form)}),
    })
    pdf._addAnnotation(annotation)


def emit(name: str, data: bytes, purpose: str, **expected):
    OUTPUT.mkdir(exist_ok=True)
    path = OUTPUT / name
    path.write_bytes(data)
    records.append({
        "filename": name, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(),
        "purpose": purpose, "expected": expected,
    })


def sized(pdf: bytes, target: int) -> bytes:
    marker = re.search(rb"\nstartxref\n(\d+)\n%%EOF\s*$", pdf)
    assert marker
    old = int(marker[1])
    assert pdf[old:old + 4] == b"xref"
    padding = target - len(pdf)
    for _ in range(8):
        delta = len(str(old + padding)) - len(str(old))
        new = target - len(pdf) - delta
        if new == padding:
            break
        padding = new
    assert padding >= 2
    prefix = pdf[:old] + b"%" + b"P" * (padding - 2) + b"\n"
    suffix = re.sub(rb"(\nstartxref\n)\d+(\n%%EOF\s*)$", lambda m: m[1] + str(len(prefix)).encode() + m[2], pdf[old:])
    result = prefix + suffix
    assert len(result) == target
    return result


def square(pdf):
    heading(pdf, "Static annotation appearance")
    pdf.drawString(40, 696, "An owned blue annotation appears below when static appearances render.")
    appearance(pdf, "Square", [40, 620, 300, 672], b"0.12 0.35 0.80 rg 0 0 260 52 re f", "Owned blue square appearance")
    pdf.drawString(40, 588, "The page content itself does not paint that blue rectangle.")
    pdf.showPage()


def redaction(pdf):
    heading(pdf, "Unapplied redaction appearance")
    pdf.drawString(40, 700, "The black overlay is a Redact annotation, not a secure redaction.")
    pdf.drawString(50, 650, "OWNED UNDERLYING TEXT - NOT SECURELY REDACTED")
    appearance(pdf, "Redact", [40, 642, 560, 672], b"0 0 0 rg 0 0 520 30 re f", "Owned unapplied redaction; underlying text deliberately remains")
    pdf.drawString(40, 610, "Extraction may retain the underlying text. Never infer secure redaction.")
    pdf.showPage()


def actions(pdf):
    heading(pdf, "Inert action controls")
    pdf.drawString(40, 680, "The document contains an OpenAction JavaScript entry and a URI link.")
    pdf.drawString(40, 650, "A passive page renderer must execute neither and create no active link.")
    pdf.drawString(40, 610, "Owned link area - do not navigate")
    pdf.linkURL("https://pdf-fixture.invalid/no-send", (40, 600, 380, 630), relative=0, thickness=0)
    pdf._doc.Catalog.OpenAction = pdfdoc.PDFDictionary({
        "S": pdfdoc.PDFName("JavaScript"),
        "JS": pdfdoc.PDFString("globalThis.__ownedPdfExecuted = true;"),
    })
    pdf.showPage()


def blanks(pdf):
    heading(pdf, "Before blank physical page")
    pdf.drawString(40, 650, "BEFORE_EMPTY_PAGE")
    pdf.showPage()
    pdf.showPage()
    heading(pdf, "After blank physical page")
    pdf.drawString(40, 650, "AFTER_EMPTY_PAGE")
    pdf.showPage()


def pages(pdf, count: int):
    for index in range(1, count + 1):
        heading(pdf, f"Physical page {index} of {count}")
        pdf.drawString(40, 650, f"OWNED_PAGE_{index:03d}")
        pdf.showPage()


def normal(pdf):
    heading(pdf, "Exact retained input size")
    pdf.drawString(40, 650, "OWNED_EXACT_INPUT_SIZE")
    pdf.drawString(40, 620, "Inert non-page padding determines the original byte count.")
    pdf.showPage()


def text(pdf, count: int):
    # Deliberate off-page stress content, not a visual/fidelity acceptance document.
    pdf.setFont("Helvetica", 12)
    pdf.drawString(40, 700, "A" * count)
    pdf.showPage()


def form(pdf):
    heading(pdf, "Interactive form refusal control")
    pdf.drawString(40, 690, "A readonly widget still belongs to a canonical AcroForm field tree.")
    pdf.acroForm.textfield(name="owned-field", value="OWNED_FORM_VALUE", x=40, y=620,
                          width=400, height=30, fontName="Helvetica", fontSize=12,
                          fieldFlags="readOnly", borderColor=colors.blue, fillColor=colors.white)
    pdf.showPage()


def encrypt(source: bytes, password: str) -> bytes:
    writer = PdfWriter(clone_from=io.BytesIO(source))
    writer.encrypt(password, owner_password="owned-synthetic-owner", algorithm="AES-256")
    target = io.BytesIO()
    writer.write(target)
    return target.getvalue()


def main():
    emit("static-appearance.pdf", document(square), "static-canvas-appearance", pages=1, annotation="Square", blueRect=[40, 620, 300, 672])
    emit("unapplied-redaction.pdf", document(redaction), "unapplied-redaction-appearance-not-security", pages=1, annotation="Redact", blackRect=[40, 642, 560, 672], underlyingTextRemains=True)
    emit("inert-actions.pdf", document(actions), "no-script-or-uri-execution", pages=1, openAction="JavaScript", uri="https://pdf-fixture.invalid/no-send")
    emit("blank-interleaved.pdf", document(blanks), "blank-physical-page-map", pages=3, emptyPage=2)
    for count in (128, 129):
        emit(f"pages-{count}.pdf", document(lambda p, n=count: pages(p, n)), "actual-page-boundary", pages=count)
    base = document(normal)
    emit("input-exact-5mib.pdf", sized(base, 5 * MIB), "actual-valid-input-boundary", pages=1)
    emit("input-over-5mib.pdf", sized(base, 5 * MIB + 1), "actual-valid-input-boundary", pages=1)
    emit("text-exact-2mib.pdf", document(lambda p: text(p, 2 * MIB - 1)), "actual-text-boundary-stress-not-visual-fidelity", pages=1, claimedTextBytes=2 * MIB, textClaimRequiresIndependentMeasurement=True)
    emit("text-over-2mib.pdf", document(lambda p: text(p, 2 * MIB)), "actual-text-boundary-stress-not-visual-fidelity", pages=1, claimedTextBytes=2 * MIB + 1, textClaimRequiresIndependentMeasurement=True)
    emit("acroform.pdf", document(form), "explicit-form-profile-refusal", pages=1, fields={"owned-field": "OWNED_FORM_VALUE"})
    for name, password in (("aes256-password.pdf", "owned-aes-password"), ("aes256-empty-password.pdf", "")):
        emit(name, encrypt(base, password), "encryption-refusal-even-empty-password", pages=1, encrypted=True, algorithm="AES-256", syntheticPassword=password, deterministicBytes=False)
    assert len(records) == 13
    manifest = {
        "schemaVersion": 1, "createdAt": datetime.now(timezone.utc).isoformat(),
        "provenance": "All content authored for Open Legal Workbench; no client data or reused external PDF.",
        "generatorSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        "authoringTools": VERSIONS, "toolRole": "Fixture authoring only; not the candidate parsing/runtime profile.",
        "fonts": "Base-14 references only; no font program deliberately embedded. Verify actual outputs.",
        "encryption": "AES salts are random; frozen SHA256 identifies each exact emitted original.",
        "limitations": "Boundary text sizes and structure require independent measurement; none establishes parser adoption, rendering fidelity or legal quality.",
        "files": records,
    }
    (ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(json.dumps({"created": len(records), "manifest": str(ROOT / "manifest.json"), "bytes": sum(r["bytes"] for r in records)}))


if __name__ == "__main__":
    main()
