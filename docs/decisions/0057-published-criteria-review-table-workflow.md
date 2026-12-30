# ADR 0057: Published criteria and exact documents to a review table

Date: 2 November 2026. Status: implemented boundary; complete verification belongs to the topic PR.
Extends [ADR 0046](0046-manual-review-tables.md) and
[ADR 0054](0054-governed-firm-criteria-and-exact-adoption.md). The
[primary-source research](../research/published-criteria-workflow-2026-11-02.md) supplies product
references and separates those descriptions from our engineering decisions.

## Context and outcome

A lawyer can already inspect a published firm version, adopt it into a matter, and separately create
a table. The next useful workflow chooses that publication and exact readable documents, then saves
the local criteria copy, origin and unanswered table together. It must work with ordinary read
authority, without a model account, hosted control plane or pilot firm.

Keep this concrete behavior in the existing review-table owner. It has one bounded local transaction
and no asynchronous execution phase. A generic workflow engine, new worker, persisted run registry
or new schema would add ownership and recovery states without improving this outcome.

## Atomic composition and compatibility

Add `POST /api/matters/:matter/review-tables/from-library` with the closed
`create-published-review-table-input` contract. Bind the exact firm item/version/SHA-256,
destination matter, new criteria-set/table identities, table title and 1–8 exact document/extraction
four-tuples. Never resolve a different publication or extraction to satisfy a stale request.

The input carries two distinct principal-scoped operation IDs: `operationId` for table creation and
`adoptionOperationId` for criteria creation. Migration 14 already requires an adoption's attributed
criteria receipt; one reused receipt cannot represent both revision 1 criteria creation and revision
0 table creation. Bind the entire normalized command, including both operation IDs, to both receipt
hashes. Reject equal IDs, changed intent and incomplete/preexisting receipt pairs.

Extract transaction-local writes from the existing owner implementation and reuse them in both old
and new operations. Do not nest the independent public adoption and table transactions. One
transaction commits the local criteria v1, immutable origin, table, empty cells, both receipts and
outbox effects, or none of them. The fresh response reads persisted table ordering, matching replay
and subsequent reads even when question IDs are not sorted.

`published-review-table-mutation` returns the current authorized table detail, exact origin,
original criteria/table creation receipts and a replay flag. Replay may contain later human answers;
it must retain original immutable criteria/input bindings and creation attribution. Editing the
local criteria set later does not change this table's v1 binding.

Keep schema 14, earlier migration bytes and SQL role grants unchanged. Reuse its protected tables,
immutable records, deferred constraints and least-privilege permissions. Preserve all existing v1
criteria/table/adoption wire shapes and meanings. Add three named contracts (140 total), generated
from their source definitions. Extract unchanged document schemas into a leaf module to avoid a
runtime reference cycle; continue exporting their established public names. The previous 137 schema
files must remain byte-identical.

## Authority and lock order

Reauthorize active principal/firm and destination matter, then lock the complete sorted union of
requested document policies and any existing destination-resource dependencies. Check each selected
original/extraction identity and digest against authoritative immutable metadata. Lock the firm item
and verify that the exact selected version remains eligible for adoption. Publisher authority is
unnecessary and does not grant matter/source access.

Acquire criteria identity before table identity, then the two operation locks in deterministic
sorted order. Recheck existing resource coordinates and source dependencies after identity locks;
refuse a raced resource requiring an unheld source policy. Keep existing adoption, ordinary table
creation and cell operations on compatible orders. Revocation or withdrawal either waits for an
authorized prior commit or causes the later command to refuse. A transaction alone is not a policy
fence; actual races must exercise both orders.

Current authority and publication eligibility precede replay. Withdrawn publication, revoked row or
matter access cannot be bypassed by an old receipt. Preserve the neutral unavailable response for
inaccessible/foreign coordinates. Conflicting identities, exact bindings or operation intent fail
without partial state, automatic rebase or application-level automatic retry.

## Bounded document selection

Add `GET /api/matters/:matter/review-table-inputs`, returning `review-table-input-list`: matter,
currently authorized ready-document summaries and their exact four-tuples, bounded at 100 with a
101st sentinel and observation time. Apply visibility before the page limit and lock selected
policy, including the sentinel, before disclosure. A repeatable-read revocation conflict fails the
whole read with a fixed unavailable response. Return no hidden totals.

Read immutable metadata only: do not load normalized document text, original bytes or private
runtime handles to build a picker. Validate document/matter/extraction coordinates and both digest
relations before returning summaries. Existing document-version IDs already address immutable
versions; this stronger request/acknowledgement binding does not establish a defect in ordinary
legacy table creation.

The browser searches only loaded filenames. Duplicate names are allowed; the visible document
version identifier and accessible description distinguish them. Selected identities survive a local
filter change, but a fresh read with missing or changed bindings clears selection. A limit is not
pagination or a claim of complete matter search.

## Browser and recovery behavior

Extend the existing exact-version Library inspector with Create review table beside standalone
adoption. Show the selected publication, matter, title, document versions and row/question count.
State that answers start empty. Keep criteria and document identities inspectable, and use the
existing table workspace as the successful completion path. Its ordinary fresh reads reauthorize the
saved table before displaying work. No success panel rediscloses cached source-derived cells.

Use native labeled checkboxes, keyboard focus, a bounded document list and the incumbent responsive
list/inspector composition. Keep UI and selection state bound to principal, exact publication and
matter. Ordinary readers can retain an unsaved same-context draft after fresh focus checks; a
publisher capability change alone must not erase their workflow. Actual scope or authority loss
expires affected state. Late reads and acknowledgements cannot restore another matter or account.

Unknown or malformed save outcomes retain the exact two operation IDs, resource IDs and input
manifest, with the existing navigation/write guard. Explicit Retry saved request sends that same
command. Validate both receipt coordinates, origin, exact selected authored content and input
manifest, including recomputing local criteria and table-input digests, before navigating. Recheck
callback ownership after asynchronous digest validation.

Commit followed by lost reply followed by withdrawal can cause replay to refuse under ADR 0054. That
refusal is not proof of rollback. After an uncertain request receives a known conflict, offer Check
requested table through its ordinary authorized exact read. Never invent a new operation, claim
nothing was created, or acknowledge an unresolved command as successful. Source revocation can still
make the requested table unavailable. Browser memory does not provide durable draft or request
recovery after tab closure.

## Verification and consequences

Require constrained-role PostgreSQL/HTTP tests for complete atomic effects and late failure
rollback, exact manifests, paired receipt replay/collisions, concurrent swapped operation IDs,
current-source union, both revocation/withdrawal commit orders, edited cells/local v2 and bounded
preauthorization. Keep ordinary adoption and table tests passing after helper extraction.

Browser tests cover actual two-document table creation, empty cells and manual answers, reload,
publication changes, lost/malformed committed replies, withdrawal recovery, ordinary-reader focus,
revoked source eviction, delayed/foreign-scope metadata, duplicate-name identity, bounds and
keyboard/responsive operation across built CSP, Vite and forwarded localhost. Use owned synthetic
fixtures and preserve zero retries and existing timeouts.

Extend actual native restart/recovery and Compose encrypted-restore consumers with this public
command and exact lineage checks. Keep standalone adoption coverage in a second matter and
historical schema-transition evidence. A new migration is unnecessary, but changed executable bytes
still require clean-head artifact and CI verification. Independent diff and rendered-surface reviews
own their actual scope. Real firm operation, model/legal usefulness, broader DOCX/Word acceptance,
artifact approval/export and generic agent composition remain separate milestones.
