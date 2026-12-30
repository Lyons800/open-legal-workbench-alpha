# Architecture

## Status

This repository implements the first local browser/HTTP/PostgreSQL/extraction workflow and tests the
domain invariants beneath it. It includes a running durable extraction worker, fenced transactions
and an atomic outbox. Configurable OIDC and persisted sessions are protocol-tested against a
synthetic signed provider. Manual review cases now retain exact source inputs, immutable findings
and attributed decisions. Model-review infrastructure records immutable manifests, dispatch intent,
budget holds and raw receipts with fenced recovery. The optional
[assessment backend](../assessments.md) adds a separately versioned workflow, exact segment/evidence
validation, immutable results and atomic human promotion. Enqueue is disabled by default; the API
and ingestion worker refuse model credentials. The separate assessment executable owns the optional
HTTPS transport. The [browser assessment workflow](../assessment-review.md) now shares the existing
review case and manual mutation authority, with additive authorized workspace/request-summary reads.
Document editing, real-provider/legal acceptance and supported installation remain subsequent
milestones. The development identity profile is local-only.

## Shape

[Personal Tasks and My work](../tasks.md) add revisioned, self-owned human work with optional
immutable review subjects. Task reads and mutations inherit all contributing source restrictions;
task completion remains separate from review decisions and worker execution.

[Manual review tables](../review-tables.md) own matter-scoped criteria versions and immutable input
manifests. Cells use independent revisions, typed source-backed observations, exact answer decisions
and append-only history. The entire row/criteria source union is authorized before reads, writes or
replay. [ADR 0046](../decisions/0046-manual-review-tables.md) specifies the boundary; migration 13
adds its records and least-privilege grants without a new service or runtime dependency.

[Single-cell assistance](../table-assistance.md) adds optional durable execution in the existing
separate model worker. Its browser inspector keeps machine suggestions separate from human answers.
An explicit version-bound human save uses the table owner's transaction and records immutable
result/reviewer attribution. Saved ordinary evidence retains the complete table restrictions through
generic source reads; cross-workflow reuse cannot weaken them.
[ADR 0059](../decisions/0059-table-assistance-human-save.md) records the schema-16 composition.

[Library discovery](../library.md) projects those existing criteria across currently authorized
matters. [ADR 0053](../decisions/0053-authorized-criteria-library-discovery.md) adds bounded global
reads and exact-version inspection while preserving the fixed source union. The subsequent
[governed Library](../decisions/0054-governed-firm-criteria-and-exact-adoption.md) adds explicit
local publisher policy, immutable source-free firm versions and typed exact-adoption origins through
the existing criteria owner. Migration 14 extends persistence and least-privilege grants;
[packaged upgrade/recovery](../decisions/0056-schema14-packaged-upgrades.md) preserves the actual
schema-13 baseline. Existing table/criteria v1 wire meaning and source restrictions are unchanged.

Use a modular monolith with separate API and worker compositions, one PostgreSQL store and a blob
interface. Isolate binary processing and executable extensions in bounded processes. Split services
when isolation, measured workload or independent ownership requires it.

The first bounded implementation stores originals of at most 5 MiB in PostgreSQL as an interim
adapter. See [ADR 0008](../decisions/0008-persistence.md); the separate local/S3 blob adapter
remains planned. The explicit local-development parser remains a bounded subprocess. The native
release profile uses the measured Bubblewrap namespace/seccomp boundary for ingestion, proposal
inspection and candidate-text comparison. [ADR 0047](../decisions/0047-native-release-recovery.md)
reconciled the schema-13 checkpoint with the earlier self-host prerequisites and defined the
allowlisted runtime bundle and isolated restore/upgrade rehearsal. This is not supported container
or confidential-firm installation acceptance.

The [container adapter](../../ops/self-host/container/README.md) consumes that exact native bundle
and fixed image assets. Its explicit parser profile preserves the inner seccomp boundary while
accommodating Docker's protected proc paths.
[ADR 0049](../decisions/0049-procless-container-parser.md) uses an empty parser `/proc` and an
image-owned checked descriptor-close launcher; native invocation remains unchanged. Separate CI VMs
build and consume the image with no application source/dependency mounts. Actual execution evidence
belongs to the [delivery record](../container-release-delivery.md) and exact-head PR checks.

```mermaid
flowchart TD
  UI[Browser and Word bridge] --> API[HTTP application commands]
  Worker[Worker composition] --> Commands[Authorized application operations]
  API --> Commands
  Commands --> Domain[Owned domain and policy modules]
  Commands --> Ports[Owned infrastructure ports]
  Ports --> PG[PostgreSQL and outbox]
  Ports --> Blob[Versioned blob storage]
  Ports --> Docs[Isolated document engines]
  Ports --> Providers[Model and connector adapters]
```

Domain code never imports an infrastructure adapter. API and worker processes share business
operations and policy; workers retain the initiating or scheduled principal. An adapter cannot
decide legal access by substituting its service account.

## Modules

| Module                 | Owns                                                      | Must not own                         |
| ---------------------- | --------------------------------------------------------- | ------------------------------------ |
| Identity               | principals and authentication mapping                     | implicit source access               |
| Policy and matters     | firm/matter restrictions and authorization decisions      | provider tokens                      |
| Documents and evidence | original/extraction versions, spans and source lineage    | editor-specific business identity    |
| Work product           | artifact versions, proposals, reviews and approvals       | model execution                      |
| Execution              | runs, attempts, leases, checkpoints and receipts          | other modules' tables                |
| Personal tasks         | self-owned work, due dates, status and immutable subjects | review approval or worker state      |
| Review tables          | criteria versions, frozen rows, cell answers and history  | model execution or artifact approval |
| Connections            | provider identity, credentials references and sync state  | platform authorization policy        |

Start modules inside `apps/server`. `packages/contracts` contains actual shared wire schemas, not
ORM records or a universal business kernel. Keep framework types and provider identifiers at
adapters. Keep the initial schema package private while its public compatibility policy is being
established.

[Matter assistance and notes](../matter-assistant.md) add a separate question subject and
append-only human note journal under
[ADR 0061](../decisions/0061-matter-assistant-and-saved-notes.md). Every result, note version and
source inspection inherits the complete selected source union, including uncited inputs. Immutable
machine origin remains separate from editable human prose. The existing separate model worker shares
currency, outstanding holds and concurrent admission across assessment, table and matter subjects.
Migration 18 is additive; no generic conversation, tool runtime or hosted service is introduced. The
manual installation can edit notes and inspect retained history while its optional assistant
dispatch remains off.

## Transaction and side effect boundary

Local state transitions use explicit transactions and revision checks. Scheduling work must share a
commit boundary with the state that caused it. External writes have operation IDs, argument hashes
and receipts. A timeout after submission is an unknown outcome that requires reconciliation, not an
automatic retry.

Document rendering, extraction and model calls are not performed in database transactions. Before
publishing their results, recheck authorization, input versions and the current worker fencing
token. The artifact commit and its local receipt must be atomic. Approval binds exact artifact and
action inputs.

## Enforcement

Dependency checks reject cycles and domain-to-adapter imports. Strict compilation, schema drift
checks and behavioral tests run locally and in CI. The isolated integration suite tests PostgreSQL
compare-and-swap behavior, outbox atomicity, revocation and restricted application SQL roles. Worker
crash/restart and stale-commit tests run against real PostgreSQL. The native artifact and disposable
recovery harness exercise complete synthetic state and a pinned schema transition. Operational
recovery/key custody, actual firm identity integration and supported installation remain release
gates.

See the [domain contracts](domain-and-authorization.md), [threat model](threat-model.md),
[integration design](integrations.md) and [roadmap](../roadmap.md). The
[deployment design](deployment.md) defines independent operating profiles and the installation and
restore acceptance test.

The
[published-criteria table workflow](../decisions/0057-published-criteria-review-table-workflow.md)
composes adoption and table creation inside the existing review-table owner's transaction. Exact
publication and document/extraction manifests, distinct criteria/table receipts and immutable origin
commit together using schema 14, with current source authority held through that commit. A bounded
metadata-only input picker avoids reading document bodies. This local operation introduces no
worker, workflow registry, provider transport, dependency or schema migration.

[Single-cell assistance](../table-assistance.md) adds a separate table-subject execution boundary
under [ADR 0058](../decisions/0058-durable-table-cell-assistance.md), with schema-15 runs, receipt
journals and immutable cited results. It shares bounded worker/HTTPS primitives and the incumbent
profile budget guard with assessments; it never invents review cases or writes human answers. Full
table dependency authorization protects embedded result evidence, including uncited rows. API and
worker execution opt-in is separate and defaults off. The cell inspector composes exact human saves
under ADR 0059, preserving ordinary evidence semantics and complete restriction lineage.
Native/Compose recovery preserves genuine historical transitions and adds schema-15 → 16 acceptance.

[Selected-cell batches](../decisions/0060-selected-cell-assistance-batches.md) add schema-17
immutable selection, child relations and operation receipts. Atomic admission shares the existing
child enqueue transaction; cancellation composes the same child owner. Progress is derived from
existing runs, with no additional execution state machine or worker. Individual human saves retain
ADR 0059.

## Matter source content search

The `source-search` owner provides bounded PostgreSQL all-words queries over currently authorized
ready DOCX/TXT initial extractions. Migration 19 stores rebuildable projection manifests and exact
byte passages; the existing ingestion worker backfills one source per tick without rewriting
extraction outcomes. Current source locks precede coverage, matching and pagination. A hit is
resolved against the canonical extraction before disclosure and independently checked by the browser
before opening the ordinary source reader and Save evidence action.

Queries remain in private request bodies and matter-scoped browser memory. Files provides a distinct
Search file content mode, compact passage previews, exact context and ordinary evidence inspection.
Uncertain evidence-save responses trigger authorized read reconciliation rather than automatic
resubmission; this is not a server idempotency or exactly-once guarantee. See
[ADR 0062](../decisions/0062-matter-source-content-search.md) for profile, limits, compatibility,
authority and recovery semantics.

Human evidence-backed notes complete the manual continuation under
[ADR 0063](../decisions/0063-human-evidence-backed-notes.md). The existing note owner resolves
selected ordinary evidence IDs, preserves canonical spans and freezes their complete inherited
source union. A separate additive v2 boundary reads legacy and new note versions; existing v1
consumers never receive a stripped new-format note. Migration 20 adds immutable evidence links
without changing the old journal or wire schema bytes. Preflight, writes, history, source inspection
and receipt replay reauthorize all dependencies. Prose revisions preserve the original selection; no
model call, source indexing dependency or new service is introduced. Product PDF ingestion remains a
separate continuation.

[Private matter conversations](../matter-conversations.md) add a linear revision/head-bound turn
journal inside the same Assistant module and execution ledger under
[ADR 0066](../decisions/0066-matter-conversations.md). Explicit prior question/result context
remains separate from canonical literal evidence. All admitted attempts contribute source
restrictions, and creator-only conversation routes preserve that complete union. No new platform or
mandatory hosted service is introduced.

[Conversation-answer notes](../conversation-notes.md) publish one explicitly selected answer through
the existing human note journal under [ADR 0067](../decisions/0067-conversation-answer-notes.md).
The additive schema-3 note freezes every admitted attempt's source dependencies at the save cut,
retains immutable answer/citation provenance, and permits ordinary attributed prose revisions.
Source-authorized matter colleagues can read the note without access to its private conversation.
Migration 23 adds an immutable origin relation and extends existing journal backstops; legacy note
contracts remain unchanged. No new runtime, provider or hosted service is introduced.
