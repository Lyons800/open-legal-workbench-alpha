# 0029 Structural DOCX targeting proof

Status: accepted bounded proof boundary; engine capability no-go. The pinned public engine's
structural bridge is blocked. Document application, candidate persistence and engine adoption are
not accepted by this decision.

Follow-up: [ADR 0031](0031-live-session-structural-mapping.md) records a separate modified-source
experiment. The published-runtime no-go and this decision's historical evidence remain unchanged.

## Context

[ADR 0027](0027-source-bound-edit-proposals.md) records a reviewed replacement against immutable
extraction evidence. Applying it requires a separate exact binding into the original DOCX. Repeated
identical clauses, table cells and Unicode make literal search or extraction offsets insufficient.
[ADR 0007](0007-document-engine-adoption.md) remains proposed, and the
[earlier measurements](../research/document-engines.md) retain their failed anchor and tracking
preservation gates.

The [pinned-source investigation](../research/docx-structural-targeting-2026-10.md) establishes why
`getDocumentStructure()`'s optional declared anchor field cannot be treated as a working bridge. The
WASM transport omits canonical anchor fields; its C# paragraph analyzer also omits the paragraph
anchor. Other public reads expose a private handle, part and text, but not the complete same-session
structural mapping required for this gate.

## Decision

Keep this work inside the excluded document-engine experiment. Retain the existing 40 fixtures,
legacy checker and reports unchanged. The new
[`structural-proof`](../../experiments/document-engines/structural-proof/README.md) directory owns a
separately versioned independent exact-node/package validator and four original synthetic inputs:
repeated siblings, repeated table-cell paragraphs, the same passage in main/header parts, and
Unicode. Measure the pinned runtime as it exists; report an unavailable binding as a blocked
capability, rather than weakening the gate or counting a refusal as an exported candidate.

An experimental structural locator binds the exact input binary SHA-256, package part, supported
node kind, expanded-QName path and same-QName sibling indices. It also binds the full original block
text and fingerprint. It has no validity against a different binary. These are local experimental
records, not new public wire schemas or durable business identities. Keep engine handles private and
session-scoped. Never infer them from the engine's private hash algorithm, zip independent
enumerations by ordinal, fuzzy-search for a replacement target, or persist undeclared bookkeeping
attributes into deliverables.

The validator independently recomputes identities and resolves precisely one authoritative node. It
checks the expected target content, complete package member/content-type/relationship inventories
and unchanged surroundings. XML comparison is namespace-aware and retains meaningful text,
attributes and supported XML node types; non-XML members retain exact bytes. A second identical
paragraph must remain compared. Unknown package changes, extra/missing parts, changed relationships
or modifications elsewhere fail. The legacy validator is not broadened by silently removing more
nodes or adding exemptions.

The validator is `exact-package-delta-v1`. Its accepted scope is exact target text and the package
outside that one paragraph; it does not verify formatting or other markup inside the permitted
target subtree. It is neither full ECMA-376 validation nor a Word fidelity certificate. Local
generated DOCX files and full diagnostics stay in ignored `.artifacts/docx-structural-proof/`;
bounded evidence is retained in the experiment's `results/bridge-proof.json`.

Bound ZIP expansion, entry count, XML and execution. Reject ambiguous names, duplicates, traversal,
malformed XML and invalid internal relationship closure. Never dereference external relationship
targets. An offline synthetic experiment is not a production document sandbox or a supported
installation profile.

A later adapter must preserve the exact original `w:trackRevisions` state while recording only the
requested changes. The engine's session recording switch does not restore this setting. Any narrow
correction must retain raw-engine and corrected-output evidence, reject unexpected settings changes
and preserve all other parts. Protected tracking remains unsupported until explicitly proved. No
correction is justified by a waived validator finding.

New revision decisions must bind an exact candidate hash and receipted added revision IDs/native
carrier hashes, with inherited revisions unchanged, including same-author and reused-number cases.
Author-name filtering is insufficient. Engine session transactions do not provide durable platform
idempotency, authorization or worker fencing.

## Consequences and next gate

The source proposal remains a useful reviewed work product, but there is no product Apply or Export
capability from this experiment. No candidate/artifact tables, worker, HTTP command, UI, approval or
delivery path is added. Default dependencies and the existing engine licence decision stay
unchanged.

The smallest follow-up is a reviewed MIT upstream read API deriving exact part/QName paths and
private handles from the same live session, with immutable reads and explicit supported scopes. It
needs a pinned source build and matching C#/WASM/TypeScript artifacts; copying a declaration or
patching only a static DTO is insufficient. Re-run the repeated-target proof before expanding to
tracking/receipts and the full fixture matrix. The research note records the observed missing local
.NET toolchain and the official build path; no toolchain or engine source modification is included
here.

Only after structural mapping and strict preservation pass can another decision introduce a
candidate-producing application adapter with fresh authorization, exact-head CAS, fencing, operation
receipts and atomic lineage. Word Windows/Mac/web, actual rendering, browser CSP, runtime
confinement and complete bundled rights remain separate gates. This decision certifies none of them.
