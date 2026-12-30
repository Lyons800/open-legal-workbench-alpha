# Owned PDF acceptance controls

Thirteen newly authored synthetic originals for Open Legal Workbench. No client document or
external PDF was reused. All visible prose and drawing instructions were authored for these
controls. Only Base-14 font references are used; readback found no embedded font program. Original
fixture content and generator source use the accompanying project Apache-2.0 licence. Authoring
libraries are not included in this capsule and retain their own terms.

`manifest.json` freezes each exact original, its purpose, authoring-tool versions and generator
hash. `verification.json` records strict structural readback, actual page counts, annotation
appearance streams, field/widget agreement, AES-256 metadata and measured UTF-8 text sizes.
The authoring/readback pypdf 6.10.0 is distinct from the proposed production parser 6.21.4.
No parser adoption follows from these controls. AES salts are random; exact frozen hashes identify
the originals. Regenerating is a new corpus version, not a byte-identical replay.

`visual-observations.json` and `render-results.json` record an independent bundled Poppler 26.05.0
read-only rendering at 72 dpi. Eight representative images were inspected. Static blue and
unapplied-redaction appearances were also compared with annotations hidden. The unapplied
redaction deliberately leaves its underlying text extractable; it demonstrates an omission hazard,
not secure redaction. A physical blank page is genuinely blank. The text-boundary stress originals
deliberately place an oversized text run outside the page and are not visual-fidelity references.

The two input controls are valid PDFs of exactly 5 MiB and 5 MiB plus one byte; inert comment padding
precedes the relocated classic cross-reference table. The two text controls independently produce
2 MiB and 2 MiB plus one byte under the recorded authoring/readback parser. Candidate runtime CPU,
memory, extraction, refusal and renderer behavior still require actual measured acceptance. Other
controls cover 128/129 pages, static annotation appearances, unapplied Redact annotations,
OpenAction JavaScript plus a reserved `.invalid` URI, a canonical AcroForm and AES-256 encryption
with both nonempty and empty synthetic user passwords.

Consumers must verify the capsule and every manifest-bound original before reading. They must
record their own exact parser/renderer/configuration identities and outcomes. These fixtures prove
no legal correctness, whole-document completeness, hidden-content safety or general fidelity.
