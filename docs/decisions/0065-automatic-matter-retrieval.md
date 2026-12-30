# ADR 0065: Exact-plan automatic matter retrieval

Date: 4 November 2026. Status: implemented on the topic branch; complete topic-head verification
required. Builds on [0061](0061-matter-assistant-and-saved-notes.md),
[0062](0062-matter-source-content-search.md) and [0064](0064-retrieval-evaluation.md).

## Decision and scope

Add independent retrieved questions inside the existing matter Assistant. Preserve the complete
selected-document v1 workflow, Files search, manual notes and the customer-operated modular
monolith. PostgreSQL owns the first retrieval adapter; no embedding service, hosted search, model
query rewrite, provider credential in the API or new execution framework is introduced.

The scope consists of the first 500 currently readable, ready DOCX/TXT original initial-extraction
versions in one matter, ordered by document UUID. It excludes unfinished uploads, notes, previous
answers, criteria, candidates, other matters and external legal sources. An accessible 501st
extraction is retained as a cap sentinel and an authorization dependency. Scope counts disclose no
inaccessible source. A capped scope, any pending/failed projection, unsupported query, no searchable
terms or no matches produces an explicit nondispatchable plan. This version does not silently omit
unready sources or offer partial-coverage inference.

## Immutable preview and query profile

Creating a preview is an idempotent saved operation, identified by principal-scoped operation UUID,
plan UUID and exact question. Persist canonical scope references and complete document/extraction
digests, the sentinel, coverage, question, normalized terms, profile, ordered candidate identities,
selected whole passages, budgets, creation time and a digest. The same operation replays the exact
plan after projection replacement; changed intent conflicts. A new plan is required to refresh
readiness or add later documents. A plan is neither an authorization token nor a model request.

The separate `pg-ranked-terms-v1` profile uses the existing `simple` passage vectors. PostgreSQL
tokenizes the unchanged question; a small explicit versioned function/question-word list removes
only the terms recorded in the implementation. Negation, obligations, numbers and defined terms
remain. Sort/deduplicate accepted terms and refuse more than sixteen. Refuse whitespace-free query
tokens over 1,024 UTF-8 bytes rather than relying on silently ignored oversized database lexemes.
The original question remains verbatim in the plan and model input. This English heuristic is not
multilingual legal understanding.

Generate OR candidates and order by distinct matched-term count, PostgreSQL cover-density rank,
document UUID and start byte. Rank is a deterministic heuristic, not confidence, BM25, proposition
support or legal completeness. The Files `pg-simple-words-v1` all-words/UUID semantics remain
unchanged. The existing 4,096-byte/512-byte-overlap canonical planner remains authoritative.

Take at most twenty candidates. Supply the ranked prefix of at most four whole passages and 8,192
UTF-8 bytes, stopping at the first passage that exceeds either budget. Never trim, skip to a more
convenient later target or use evaluation relevance labels. Charge overlap each time it occupies
context. Persist candidate and selected identities separately. These budgets retain comparability
with the preceding experiment; they are not measured optimum legal-search settings.

## Genuine sources and exact context

Resolve candidates against canonical full extraction bytes, full-text digest, original digest,
immutable IDs, UTF-8 boundaries, literal range and quotation hash before committing the plan. At
admission and dispatch, reconstruct selected excerpts from genuine complete extraction records. Do
not manufacture a shortened extraction or change its complete-text digest. Large genuine extractions
retain the existing 5 MiB source bound; only supplied excerpts occupy model context. Actual
serialized request bytes, including question, segment metadata and extraction notes, must also
satisfy the configured processor input limit and fixed transport limit.

An internal schema-2 Assistant manifest freezes the complete retrieval plan and uses prompt/context
version `matter-retrieved-passages-v1`. Segment IDs bind the immutable manifest, exact plan and
source range. The original schema-1 complete-context manifest remains byte-identical. The existing
answer schema is reused inside explicitly new retrieved-question response envelopes; this does not
change any named v1 wire meaning.

Only quotations uniquely located within actually supplied segments can become citations. Resolve
them to ordinary canonical half-open UTF-8 spans at independent fenced publication. Text elsewhere
in the same original document is not citable merely because the original is available. Literal
location establishes provenance, not support for a claim. Retrieved-only scope and limitations stay
visible. A retrieval miss never establishes that an obligation or clause is absent.

## Complete authority and durable execution

Conservatively retain every considered scope source, including sources not selected or cited and the
cap sentinel, as a disclosure dependency. Reauthorize complete scope for plan reads/replay,
preflight, run admission/replay, history/status, results, source inspection, cancellation, worker
dispatch/validation and publication. Bindings are checked from canonical metadata; history and
status do not load 500 document bodies. History locks one sorted union of unique scope sources per
transaction and filters each historical row independently. Denial of one old scope does not hide
other readable history. History returns bounded run metadata and small plan summaries; full scope
and candidate text are returned only by exact inspection endpoints.

Processor authorization requires the complete frozen scope, not only transmitted sources. Hold the
existing processing-policy revision lock before matter/source locks. Apply the existing processing
owner's bounded authorization rule to every source, using batches of at most eight under that same
policy lock. No existing selected-review source limit or grant meaning changes.

Reuse the existing Assistant execution journal, budget guard shared with table assistance and
assessments, lease fences, operation receipts, cancellation, immutable dispatch intent, raw response
receipt, independent decoding and unknown-outcome handling. Never reretrieve at dispatch or
automatically resend a possibly sent request. No model call occurs for a nondispatchable plan. The
existing explicit matter-assistance execution switch and profile approvals remain required.

## Compatibility and notes

New endpoints live under `/api/matters/:matterId/assistant/retrieval/{plans,runs}` with separately
named closed schemas. Legacy Assistant history/read/source/cancel/result endpoints exclude or refuse
retrieved runs. Retrieved run/result envelopes contain the actual supplied source subset and
complete plan; clients must retain that plan when interpreting those nested values.

Retrieved-result note adoption is deliberately unavailable in this slice. Existing note contracts
cap the source union at four and do not represent the larger retrieval scope. Both application
creation and a schema-21 database trigger refuse a retrieved origin rather than copying only cited
sources into a less restricted note. Manual notes, human evidence notes and original full-document
answer adoption retain their existing meanings. A future additive note-origin/version decision must
preserve the complete retrieval dependency union.

Migration 21 adds immutable plans, subject/plan consistency and note-origin guards, plus explicit
least-privilege plan SELECT/INSERT. Migrations 1–20 remain unchanged. The new model-worker
executable checks the exact migration ledger and application role before claiming work or sending
inference. The supported upgrade protocol stops the API and every worker, migrates, then replaces
all binaries together. Mixed-version operation and rolling upgrades are unsupported. An older
already-running unpackaged worker cannot acquire a new startup guard retroactively; its v1 manifest
reconstruction rejects a schema-2 dispatch, but it could still claim or fail that run. This is not a
mixed-version safety guarantee. Older packaged API/ingestion runtimes retain their existing ledger
checks. Actual schema-20 upgrade, restore and packaged-consumer proof belongs to integrated release
verification; this ADR does not claim that proof merely because SQL compiles.

## Verification and limits

Require pure plan/context/citation tests, closed browser/server contract parity, constrained-role
PostgreSQL and authenticated HTTP with the existing owned verified HTTPS peer. Cover natural query
normalization, stop-only/oversized/excessive terms, no matches, indexing failures/caps, exact replay
after rebuild, large genuine extractions, Unicode anchors, changed intent/digests, all-scope grants
and revocation, inaccessible history filtering, legacy refusal, worker fencing/cancellation/recovery
and direct note-origin refusal. Require integrated built-CSP/Vite/forwarded browser verification,
independent actual-diff/rendered review and genuine upgrade/restore proof before release claims.

The initial public evaluation partition is author-known and has already informed design. Report that
contamination explicitly. Add a new frozen evaluation version before claiming untouched comparison
evidence. Mechanical span checks, synthetic peers and small retrieval measurements do not establish
citation support, qualified UK/Ireland legal usefulness, live provider performance, prompt-injection
resistance, production latency or confidential firm acceptance.
