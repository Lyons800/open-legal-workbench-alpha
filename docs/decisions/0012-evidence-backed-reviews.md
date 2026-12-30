# 0012 Evidence-backed human reviews

Status: implemented bounded manual-review slice. Model generation, formal approval and editable DOCX
artifacts remain separate adoption/acceptance gates.

## Decision

Add an owned reviews module inside the modular server and a browser Reviews section beside Sources.
A case binds one to eight exact original/extraction versions and hashes plus an optional immutable
plain-text playbook. The server selects these bindings from authorized stored inputs and computes a
canonical input-set digest; callers cannot supply actors, hashes, derived dependencies or versions.

Findings are immutable human-authored records backed by one to eight existing exact evidence spans.
The repository resolves stored historical evidence and rejects spans outside the frozen input set. A
finding cannot silently change after a decision. Retain, dismiss and reopen append attributed
history; they are annotations, not legal correctness judgments, partner approval or export consent.

Every mutation advances one case revision. Expected-revision checks, row locks and compare-and-swap
reject concurrent/stale writes. Record, revision and outbox updates commit together. Findings and
decisions remain separately immutable; database triggers also prevent changing the original case
manifest or adding/removing its lineage later.

## Authority and scope

Each active matter member with current access to **every** input can inspect and annotate a case.
Use that authenticated principal for attribution; never accept the author from the request body.
Ordered source-grant locks hold current authority through commits. Lists, case titles, findings,
evidence and decision history inherit the complete input-source intersection, including uncited
amendments. Revocation hides retained records rather than deleting their audit history.

The bounded profile permits 200 cases per matter, 200 findings per case and 1000 decisions per case.
The matter-wide capacity limit is operational metadata: an exhausted capacity response can reveal
that the shared matter quota is used, even if the caller cannot inspect every case. It discloses no
case title or contents; do not claim complete resistance to capacity side channels. Case lists
contain only authorized cases and their counts. Pagination/configurable capacity and source-specific
analyze/approve roles are later work before larger firm installations.

## Browser and compatibility

The interface supports real saved cases, findings and human dispositions. It renders plain text,
exact stored quotations and immutable provenance. Historical quotations never retarget to a newer
extraction. Sources and Reviews preserve local drafts when switching sections; visibility changes
stop read effects, and re-entry rechecks authoritative data. Session loss removes both sections.
Changing matters removes their state.

New private v0 review contracts and routes are additive. Generated JSON Schema remains the source of
wire validation, including the CSP-safe browser interpreter. The current version-1 finding content
is immutable; a future editing/versioning command needs an explicit compatibility decision. No model
output is fabricated and no suggested text is represented as a modified Word document.

## Validation

Pure tests cover canonical manifests, Unicode, immutable snapshots, evidence identity and revision
conflicts. Fresh PostgreSQL tests exercise nonowner grants, complete lineage, historical
extractions, concurrent annotations, immutable SQL guards, late outbox rollback and capacity
enforcement. HTTP tests use actual TXT/DOCX ingestion and evidence, colleague decisions, restart and
uncited-source revocation. The final browser acceptance record lives in the development guide.

The chosen scope implements the next [delivery plan](../plans/README.md) increment. The broader
[complete workflow](../first-slice.md) and [editing gates](../plans/document-editing-gates.md)
remain open: a useful issue list does not establish model quality, UK/Irish legal competence,
faithful Word editing or a production installation.
