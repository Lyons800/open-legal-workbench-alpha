# ADR 0037: Read-only proposal-to-DOCX target inspection

Status: implemented bounded inspection; candidate preparation remains planned.

## Context

Saved proposals bind immutable extraction evidence. Extraction byte offsets are not OOXML paths:
tables and paragraph joins introduce separators; the same quotation can appear at several locations.
The offline engine experiments establish technical feasibility, but are not product adapters or
authority to edit an uploaded source. A useful first product boundary is to inspect an exact current
proposal version against its original without introducing artifact writes.

## Decision

Add the authorized read
`GET /api/matters/:matter/reviews/:review/edit-proposals/:proposal/versions/:version/source-binding`.
This additive contract leaves existing proposal/review responses and persistence unchanged. The
response schema is version 1; new clients explicitly validate it. It is a read-time observation,
never an editing capability, durable approval or executable engine handle. The route rejects
queries, noncanonical versions and unsupported methods, and responses use `Cache-Control: no-store`.

Use a separate application port for an authorized snapshot. Reauthorize **every** review input,
including uncited sources, before loading the exact head proposal version, source span, original
bytes and extraction identity. Release the SQL transaction before parsing. Reauthorize again after
success, unsupported preflight or parser failure. Revocation returns the same unavailable response;
proposal/review/source identity drift conflicts. Inspection writes no records, revisions or outbox
events. A plain-text source or unsupported extractor/configuration/replacement can return a scoped
unsupported observation without opening a parser.

The bounded Python inspector calls the unchanged `stdlib-text` 1.0.0 extractor, then reproduces its
exact accepted main-body traversal while retaining actual node paths. Unlike the legacy text read,
the location profile additionally requires exactly one internal package-root office-document
relationship to `word/document.xml` and one unambiguous matching content-type override. A decoy
fixed part beside an alternate declared main part cannot resolve. The domain requires complete
normalized-text, warnings, configuration, original hash and UTF-8 evidence correspondence. It checks
both global extraction and paragraph-local byte ranges and refuses split UTF-8 scalars. It never
locates a target by searching the document for the quotation. Repeated paragraphs map to distinct
source paths. A repeated needle **within** the located paragraph remains unsupported for the current
literal engine API.

The first `stdlib-main-single-run-v1` profile supports a direct main-body transitional
WordprocessingML paragraph with one ordinary text run, no formatting/properties/revision
carriers/comments/PIs, no ambiguous edge whitespace, and at most 64 KiB of paragraph text.
Replacement is nonempty, at most 16 KiB UTF-8 and excludes control characters. Deletion, split runs,
tables, nested stories, generated separators and broader editing profiles stay unsupported. Any
document-protection element, including explicit false, conservatively refuses this profile; this is
a platform profile decision, not a claim that false enables protection in Word. The full original
fingerprint and exact paragraph XML/text hashes accompany a resolved observation.

The new subprocess protocol is distinct from ingestion's unchanged four-field output. It pins a
profile hash, bounded fields and schema. Python uses isolated mode, a fixed environment, existing
archive/XML checks and CPU/address-space/file resource limits. The Node owner caps streams and wall
time, kills on budget failure and waits for process close before settling. No raw stderr is
returned. The API process permits at most two active inspections and refuses excess work without
queuing source bytes or opening more parser processes; completion or failure releases capacity. This
is a bounded process boundary, **not an OS sandbox**. No engine runtime, network transport,
dependency, migration or hosted service is introduced.

In the browser, **Inspect DOCX target** lives inside the selected proposal version. Show the human
location first and collapse technical paths/hashes. Historical versions are read-only and cannot be
inspected by this endpoint. Account, permission, review revision and selected-version changes evict
or fence late observations. Reentry/focus follows the existing complete-review authorization
lifecycle; this is not continuous revocation notification.

## Alternatives and consequences

Searching for the first matching quotation can silently select the wrong original. Treating
generated extraction separators as an editable range grants nonexistent node authority. Importing
experimental engine objects into the domain couples source identity to private session state.
Persisting a location as authority creates stale permissions and does not remove the need for
preparation-time validation. The deliberately narrow profile yields useful unsupported states while
preserving these boundaries.

Candidate preparation must independently reproduce and reauthorize the source, run a confined engine
adapter, persist immutable lineage through a fenced outbox workflow, validate final output bytes and
expose actual progress/recovery. An inspection response cannot replace any of those steps. Applying
or approving an artifact, downloads, general editing and Word compatibility remain separate gates.

## Verification and research

Owned synthetic controls cover exact repeated Unicode paragraphs, generated boundaries, split
scalars, tables/wrappers/revisions, namespace-prefix-independent fingerprints, protection, safe
parser failure and input immutability. Domain controls reject tampered identities/projections. Real
HTTP/PostgreSQL tests cover current-version conflicts, uncited-input revocation during parser
failure and concurrent changes; browser tests cover actual DOCX resolution, unsupported/retry and
late revocation/account responses under built CSP and Vite.

[Microsoft's document-protection reference](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.documentprotection?view=openxml-3.0.1)
describes the native element. For the next adapter, the
[Node permission documentation](https://nodejs.org/api/permissions.html) explicitly excludes
malicious code isolation, and the
[kernel cgroup v2 documentation](https://docs.kernel.org/admin-guide/cgroup-v2.html) defines
resource controllers and delegation. Our architectural inference is to prove a separate Node/WASM
isolation profile: the Python parser's syscall/thread/memory restrictions cannot simply be relaxed
or assumed to fit the engine. No such isolation proof is claimed by this inspection.
