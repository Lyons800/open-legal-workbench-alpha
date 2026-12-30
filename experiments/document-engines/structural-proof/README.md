# Exact structural DOCX targeting proof

This is an offline first-gate experiment, excluded from the product dependency graph. Its current
result is **no-go for the pinned engine's structural binding capability**. A passing test harness
reproduces that limitation; it does not mean an edit or candidate succeeded. No source document is
modified, saved or published by the engine probe.

## Reproduce

From the repository root, with pinned Node 24 and Python 3.12/3.13:

```sh
npm ci --prefix experiments/document-engines/runtime --ignore-scripts --no-audit --no-fund
pnpm document:proof
```

The runner verifies all 40 legacy fixture hashes, reproduces the four new manifest entries, runs
independent Python behavioral tests and six real pinned-engine cases, then probes the new fixtures.
It writes generated originals, projections and the current report only under
`.artifacts/docx-structural-proof/`. `pnpm document:proof --record` additionally updates the
retained synthetic report at `results/bridge-proof.json`; review that explicit evidence change
before commit. No existing reports or original fixture bytes are overwritten. The separate CI
workflow runs the same proof without adding the engine to the platform workspace. GitHub job
execution is currently blocked by the account billing/spending restriction; local success is not a
CI run.

## First-gate result

The four original Apache-2.0 controls contain identical paragraphs in the body, repeated table
cells, matching main/header paragraphs and a split-run Unicode paragraph. Their immutable binary
hash, source version, projection profile/hash, exact part URI, expanded-QName path with one-based
same-name sibling indices, full text/hash and XML-node fingerprint define distinct local anchors.
The historical extracted-text `SourceSpan` is not used as an OOXML coordinate. These are
experimental identities, not published platform contracts or persisted business records.

`opc.py` resolves every generated anchor against the actual input before engine inspection.
`engine.mjs` then observes Docxodus 14.2.0: static structure entries have no anchor IDs;
live-session handles have part and text/hash but no source path. Identical siblings have distinct
private handles and identical visible text/content hashes. Internal IDs alter their raw subtree
serialization without establishing their source location. The probe deliberately does not pair
ordered lists, search global text, strip IDs to manufacture correspondence, mutate, save or produce
candidates. It labels its own caller-coordinate checks `sourceBindingsValidated: false`; the
independent source projection check is recorded separately. A future upstream change to the measured
missing-anchor assumption fails the harness and requires a new reviewed implementation and evidence.

The stronger 50-input editing matrix, tracking-setting correction, receipted revision decisions,
head CAS/idempotent artifact publication and application/browser integration are not attempted after
this first gate fails. Legacy 200-operation measurements retain their original meanings and
failures. The [research](../../../docs/research/docx-structural-targeting-2026-10.md) describes the
smallest same-live-session upstream API needed next and its build/rights requirements.

## Independent validator boundary

The versioned `exact-package-delta-v1` control does not import an engine. It validates bounded ZIP
members, canonical package paths, XML without entities/DTDs, content-type declarations and closed
internal relationships. External relationship metadata is inspected without network resolution.
Projection supports ordinary paragraph/run text in reachable main/header/footer/note stories and
cells. It excludes complex inline content, revision/control/drawing ancestors, changed properties
and oversized text; it does not flatten those scopes into editable anchors.

Delta checks compare the complete member inventory, binary parts, XML attributes/comments/PIs and
all content outside **one exact named paragraph path**. They retain namespace declarations
conservatively, including prefix meaning/placement; benign namespace-prefix rewrites may therefore
be refused. No `Unid` attribute or tracking-setting delta is waived. The selected paragraph must
have the expected full visible text; significant tail text remains outside the permitted mask.
Unchanged relationship sets are not approximated by subset membership.

A handcrafted two-occurrence validator control proves that changing only the selected second
paragraph passes, while changing both matching paragraphs fails. That control is not an
engine-generated candidate. The report explicitly sets `intraTargetFormattingVerified: false` and
`wordCompatibilityVerified: false`: masking the target paragraph does not establish preservation of
its run formatting, review state or other internal structure. This checker is neither complete
ECMA-376 validation nor a replacement for the unchanged OpenXML SDK checker. Such gates are still
required before any candidate-producing adapter is accepted. Protected-document changes are refused.

## Scope and rights

Only owned synthetic input is accepted by this harness. Its fixed subprocess timeouts and size
bounds are experiment controls, not a security sandbox for uploaded files. No real client data,
provider account, external source fetch or product database is involved. Docxodus remains pinned at
14.2.0 in its existing isolated MIT runtime. Original proof code and fixtures are Apache-2.0; no
third-party code, SDK, engine binary or new font is vendored. Complete .NET/WASM/font and
installation-image rights inventories remain adoption gates.

Microsoft Word Windows/Mac/web, visual fidelity, fonts, accessibility, browser CSP, collaboration
and supported installation remain unaccepted. Any bundled LibreOffice rendering of these synthetic
controls is a bounded inspection aid; it is not Microsoft Word evidence. See
[ADR 0029](../../../docs/decisions/0029-structural-docx-proof.md).
