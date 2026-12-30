# ADR 0046: Manual review tables and versioned criteria

Status: accepted for implementation, 31 October 2026. Delivery and verification are recorded
separately; this decision does not establish native Word acceptance or a supported installation.

## Context

A review table is a persistent comparison artifact: selected source documents are rows and authored
questions are columns. Existing review cases own findings, personal tasks own work status and
assessment runs own execution. None is a suitable container for an editable table. The
[table plan](../plans/review-tables.md) calls for a complete manual workflow before optional model
population. The first implementation stays inside the current matter Reviews surface, works without
a provider account and adds no runtime dependency or general workflow framework.

## Records and compatibility

Add a `review-tables` domain module, authorized application operations and ports, one PostgreSQL
adapter and migration, versioned closed wire contracts and a browser table with a cell inspector.
The contracts are additive version 1 objects; existing review, assessment, task, evidence and
candidate semantics remain unchanged. Both the server validator and CSP-safe browser interpreter
consume the same schemas. Domain decisions import no HTTP, PostgreSQL, model or connector SDK.

A criteria set has an immutable matter, creator, creation time and complete contributing source
manifest, including sources used to author its questions or instructions. It starts with version 1;
a revision appends a numbered immutable version and updates the latest-version/title projection. All
versions retain exactly the set's original source manifest. Adding or removing contributing sources
requires a new set. This deliberately avoids authorizing one version while disclosing another
version's source-derived instructions. Criteria without source examples still require matter
authority and an explicit authored provenance note; that note is an attestation, not verified rights
or proof that omitted dependencies do not exist.

Each version stores its ordered questions, title, instructions, provenance, exact source manifest,
author/time and canonical SHA-256 digest. The digest includes the schema version, matter/set IDs,
version number, title, instructions, provenance, ordered questions and full source manifest. It
excludes authorship and time. A digest establishes content identity, not a signature or legal
correctness. UUIDs are normalized to lower case; displayed titles, questions and choices are
trimmed. Instructions, provenance, answers and notes preserve exact Unicode and line endings.
Canonical JSON sorts object keys recursively, preserves array order and uses UTF-8 for SHA-256.

A table permanently binds its own matter, title, creator/time, selected exact document/extraction
manifest and selected criteria set/version/digest. Its input-set digest binds the complete row
manifest and criteria reference. Changing inputs or criteria creates a new table. The aggregate
revision starts at zero and advances for accepted cell events; it is a display/order projection, not
a whole-table write precondition. Each cell uses the stable composite identity
`tableId / rowDocumentVersionId / criterionId`. A cell has its own CAS revision starting at zero so
edits to different cells do not create false revision conflicts. Storage may briefly serialize
aggregate projection updates without weakening these independent preconditions.

## Answers, decisions and history

Question types are text, boolean, real date-only and a declared single choice. Typed values use
closed discriminated objects; boolean `false` is an answer and is never treated as missing. The
following answer states are distinct:

- `unanswered`: no value, evidence or rationale; initial and explicitly cleared state.
- `answered`: a typed value, 1–8 existing saved SourceSpan IDs from that exact row and an optional
  rationale. The application independently resolves source/extraction identities, quote, quote hash
  and half-open UTF-8 offsets before accepting the answer.
- `not-found`: a nonblank inspection rationale, without invented evidence or a value. This is a
  human observation about the inspected row, not proof of legal absence or completeness.
- `interpretation`: a nonblank rationale explicitly lacking a supported typed answer. No fabricated
  citation or source-backed value is implied.

An answer or explicit clear increments both cell revision and answer-version counter and resets the
current human decision. Clear records a real new unanswered version; reads never fall back to an
older answer. A decision names the exact current answer version and records `accepted`, `rejected`
or `needs-review`, note, actor and time. An unanswered cell cannot receive a decision. Decisions
advance the cell revision but leave the answer-version counter unchanged. Accepted means the
reviewer's cell decision; it is not approval of a document, artifact, table or export.

Lock and unlock are explicit attributed events. While locked, a cell refuses answer, clear and
decision mutations until an authorized unlock; unlocking preserves the answer and decision. Lock
changes advance the cell revision without changing answer version. No background work is dispatched.
A future generator must use these same exact identities and preconditions and cannot overwrite a
locked or subsequently edited cell or inherit an earlier decision.

Every mutation appends a full immutable cell snapshot event with its kind, actor and time. Current
state is a projection; previous snapshots retain earlier values and decisions. The history read
returns the bounded complete authorized event sequence, excluding the synthetic initial revision
zero. No separate history route can bypass whole-table authorization.

## Authority, transaction and replay

Read and mutation authority follows existing manual review policy: an active principal in the active
firm with current membership of the matter, and current access to every contributing source. This
slice adds no new supervisor, assignment or ownership-only role. Every currently authorized matter
member may edit criteria, table cells and locks. Creator attribution is not an access grant.

The complete table inherits the union of all row inputs and criteria dependencies, including uncited
sources and instruction sources. Authorize this complete union before disclosing titles, rows,
cells, source references, counts, decisions, history or receipts. If any dependency is revoked, the
entire table becomes unavailable; v1 makes no partial-redaction claim. Criteria reads and reuse
similarly require every fixed set dependency. A task, review link, guessed UUID or successful login
cannot grant access. Reauthorize reads, mutations and exact idempotent replays against authoritative
current policy; replay never becomes a historical disclosure bypass.

Acquire policy/source locks in deterministic order before resource and operation locks. CAS changes,
immutable versions/events, local operation receipt and outbox commit atomically. All mutations carry
an operation UUID. Its principal-scoped receipt binds the command kind, matter/resource coordinates
and canonical normalized request digest. An exact replay returns current authorized state with the
original immutable receipt; reusing an operation UUID for a changed request conflicts. Check replay
before the append capacity so a successful operation can still be recovered at the limit. These
receipts establish one local committed effect; no exactly-once external execution is claimed.

Receipt kinds make revision interpretation explicit:

- `criteria`: `resourceId` is the criteria set ID and `appliedRevision` the appended version.
- `table`: `resourceId` is the table ID and `appliedRevision` its creation revision, zero.
- `cell`: `resourceId` is the table ID, with explicit row document-version and criterion IDs;
  `appliedRevision` is that cell's revision, independent of the table's aggregate revision.

A reply may include a later current state after an exact replay. The browser validates the receipt's
operation and full coordinates before acknowledging its retained command; it never replaces an
unrelated inspector from a delayed response. Unknown write outcomes retain the exact command for
explicit recovery and block competing in-app edits/navigation. Authority loss evicts source-derived
state and drafts; signing out remains available. No unknown mutation is silently converted into a
new operation.

## Bounds and navigation

V1 permits 1–8 rows, 1–10 criteria and at most 80 cells. Criteria sets have at most 30 versions.
Each cell has at most 100 immutable events; subsequent writes fail explicitly, while reads and
successful exact replays remain available. Titles are at most 200 Unicode scalars,
questions/provenance/decision notes 2,000, instructions/answer text/rationale 4,000, choices 2–20
entries of at most 120 scalars. All new text rejects NUL and unpaired surrogates. Calendar dates are
real `YYYY-MM-DD` dates without time, offsets or rollover. Existing 5 MiB intake limits stay intact.

Criteria and table lists authorize all dependencies before selecting at most 100 visible records.
They disclose the authorized scope, limit, `hasMore` and observation time; no inaccessible totals or
hidden-row counts. This is a bounded first page, not a claim of full search or pagination. Exact
links remain resolvable even if an authorized record is outside the first page. No new Library
navigation item, firm-wide publication, model action, formula, export, assignment or notification is
introduced by this decision.

## Verification

Require pure tests of immutable criteria reuse, canonical identities, typed values, explicit clear,
exact answer decisions, locks, stale same-cell changes and capacities. PostgreSQL and HTTP tests
must cover cross-matter/firm access, forged spans, uncited row and criteria-source revocation on all
paths, independent-cell races, changed-body retries, rollback and the constrained SQL role. Isolated
built-CSP, Vite and forwarded browser tests cover create/reuse, evidence inspection, correction,
decision/lock, reload, exact links, keyboard/mobile operation and uncertain/stale response recovery.
Provider/model quality, native Word fidelity, document approval/export and supported self-host
release remain separately gated.
