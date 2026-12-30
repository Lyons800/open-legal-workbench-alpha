# Internal PDF ingestion store prototype

This schema25 slice connects the existing single fenced ingestion loop to an optional
exact-configuration PDF extraction port and atomic document/extraction/page-map publication. It does
not admit PDFs through an upload route, change the v1 MIME/envelopes, configure a provider, or
establish parser truth. Authored identity fixtures measure storage and scheduling mechanics only.

## Queue and authority

The shared queue owner retains the legacy schema1 input and completion-receipt serialization and six
safe legacy error codes. The immutable row profile selects publication. A worker without a currently
available, exact-configuration PDF runtime claims only legacy work. Configuration withdrawal stops
PDF claims without consuming attempts; withdrawal after claim records a bounded retry before
disclosing staged bytes. Current matter/actor authorization, lease/fence checks and
completed-document grants remain authoritative inside each transaction.

The application policy owns frozen result/failure snapshots before asynchronous heartbeat teardown.
PDF_CLEANUP_UNCONFIRMED immediately quarantines the exact runtime owner even if the lease is already
lost. Parser/runtime-unavailable outcomes withdraw it. A notification callback cannot restore this
monotone local ownership state. This application-policy latch neither implements nor proves an
operational bootstrap/reprobe exists: an operational restart/reprobe must create a new, actually
validated capability.

Queued retry, claim, cancellation and success clear PDF detail. Terminal parser failures retain one
closed safe PDF reason alongside the existing legacy category. No raw error text is persisted.

## Atomic publication and replay

The caller-transaction staging seam accepts real reserved job/document/extraction/map IDs and a
bounded owned byte/configuration snapshot. It generates no document IDs or parser evidence. The
caller owns BEGIN/COMMIT and must make future operation mapping atomic with staging.

Completion validates the retained schema2 input, original/text/configuration bindings, exact UTF-8
page partition and public page-map validation. Document, extraction, configuration/map, current
grant, run receipt, job state and outbox publish in one transaction. Replay uses retained
document/extraction/map times and the full result arguments digest; it does not mint another map or
timestamp. Completed replay requires current source authority. A caller cannot reinterpret a queued
legacy row as PDF.

## Mandatory gates before admission

- Reserve schema26 for a scoped immutable upload-operation relation keyed by firm, actor, matter and
  client UUID. Bind a separate upload-intent digest; do not change schema2 input SHA. The existing
  operation receipt must be resolved within the caller transaction and checked against current
  authority before capability checks. No cross-creator existence lookup, original-content
  deduplication, retryable submission API or schema26 SQL is included here.
- Normally integrate the reviewed fixed runtime source and assemble/probe its capsule from this
  branch's own source. Never borrow ignored runtime artifacts, historical configurations or
  caller-declared capabilities. Actual owned parser-to-database acceptance is pending this gate.
- Complete the closed-v1 consumer audit and versioned client rollout for
  ingestion/home/files/search/retrieval/direct selected
  sources/conversations/model/table/note/fidelity. After current authorization, every unsupported
  direct or collection path must fail closed with the owned source-profile outcome before counts,
  limits or prompt assembly. Other creators' pending inputs remain concealed.
- Couple later schema26 activation to migration registry, least-privilege role preparation, package
  closure and genuine historical/new populated-queue recovery. Admission, physical
  touch/AT/cross-browser UX, parser semantic acceptance and real legal-workflow acceptance remain
  separate gates.

## Verification status

The first frozen source passed all 863 repository check cases and the focused synthetic matrix; its
full integration run failed because a genuine schema20 recovery phase incorrectly used the current
schema25 queue owner. The corrected phase uses its already byte-verified historical fixture/module
closure; the current schema25 verifier remains current. Finite false/throw availability controls
failed against that first policy source before the owner-latch repair.

The corrected-source policy controls pass 30 cases. Its focused real-role queue, legacy ingestion
and genuine historical recovery matrix passes 42 cases, including distinct 23→24 and 24→25 populated
upgrades and fresh restores. Final milestone validation also requires source-matched full repository
checks and isolated integration receipts. No runtime integration, route admission, deployment or
handoff readiness is established by these synthetic mechanics.
