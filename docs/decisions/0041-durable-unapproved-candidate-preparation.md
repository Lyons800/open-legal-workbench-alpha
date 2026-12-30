# ADR 0041: Durable preparation of private, unapproved document candidates

Date: 29 October 2026. Status: implemented on the candidate topic branch; experimental adapter
remains disabled by default. Depends on [ADR 0040](0040-confined-literal-candidate-proof.md).

## Decision and scope

A saved proposal can request an asynchronous, immutable candidate preparation. The API enqueues an
exact request and outbox event in one transaction. A separate document worker without model
credentials performs source reproduction, confined mutation/save, independent validation and a fresh
final-byte reopen. A validated result becomes a private **unapproved** candidate, with separate
original, raw, final and receipt hashes. This changes neither the original document nor the proposal
decision. There is no browser preparation action, artifact approval, download, tracked delivery or
general editor adoption in this slice.

`DocumentCandidates` owns the authorized application operations; `CandidateRepository` implements
both its store and the worker's fenced interface. The pure `document-candidates` module owns finite
canonical identities and bounds. Versioned contracts contain exact request identities and bounded
status/inspection metadata. Runtime directories, manifests, bytes, full private receipts and engine
handles are never client-selected or returned through these routes.

## Durable state and concurrency

The existing execution kernel supplies queued/running/completed/failed/cancelled state,
monotonically increasing fences, database-clock leases and a maximum of three claimed attempts. A
private produced journal is separate from public candidate publication:

1. Freeze principal, matter, review revision and full input-set hash, proposal/version, exact
   original and extraction IDs/hashes, UTF-8 half-open evidence range, selected/replacement hashes
   and the operator profile's configuration/manifests/validator identity.
2. Atomically create the execution, immutable preparation manifest and queued outbox event. The
   per-principal/review operation UUID identifies one intent. An authorized identical retry returns
   that run, including terminal history; different request parameters conflict. Replay precedes
   freshness checking, but follows current authorization. A profile change does not retarget an old
   operation to a new engine.
3. Claim under consistent authority → source → review → execution lock ordering. Matching profiles
   are filtered before bounded queue discovery. Expired attempts receive a new fence. Parsing and
   mutation occur outside all database transactions.
4. Load, heartbeat, produced persistence and publication recheck the initiating principal, every
   review source (including uncited inputs), exact frozen identities, configured profile and live
   fence/lease. Authority rows use locks that block concurrent deactivation. Fresh database time is
   checked before fenced writes. Database errors and uncertain acknowledgements are reconciled by
   state, rather than treated as proof of failure or permission to publish.
5. Persist immutable raw/final bytes and a bounded receipt under the live fence. Publication
   rehashes those bytes, revalidates receipt bindings, and atomically inserts the unapproved
   artifact, completes the run and emits its outbox event. No partially published candidate is
   visible.

Crash before durable produced persistence may repeat computation under a new fence; exactly-once
computation is not promised. Crash after produced persistence resumes publication without executing
the engine again. Produced rows cannot be changed or deleted by the application role. If attempts
are exhausted, the run fails without publication. A profile mismatch is never executed: queued work
waits for restoration of its exact profile or authorized cancellation. This initial implementation
has no operator retarget command or automatic retention/deletion service.

Cancellation locks the same execution boundary as publication. Cancellation winning first prevents
staging/publication; completion winning first makes cancellation conflict. Repeated cancellation is
an idempotent no-op. Heartbeat loss, authorization failure and shutdown abort the active adapter;
its promise settles only after owned processes, cgroups and scopes are cleaned up. Abandoned jobs
remain recoverable through lease expiry. Terminal or cancelled private journals remain inaccessible
through inspection routes.

## Confined service and deployment boundary

`services/document-candidates` owns the enforcement implementation. Existing experiments import
compatibility entries into those same sources; product code cannot import experiment harnesses. The
inherited capability directory names preserve traceability to the measured proofs. The API imports
profile parsing only. The separate worker is the only application executable importing the optional
adapter. It uses fixed operator-staged bundles; a request never builds or downloads an engine. A
confined Python preparation step independently reproduces the existing product extraction, traversal
provenance and complete OPC projection before selecting the bounded literal operation.

This is the narrow ordinary main-body/single-run product binding profile with a nonempty bounded
replacement. The broader experimental corpus does not expand that product contract. Failures are
closed and have generic public codes. Unsupported hosts, profiles, source structure, preservation or
cleanup prevent publication. Existing original/extraction versions remain immutable.

The application role receives only enumerated candidate table privileges, not ownership, schema
creation, mutation of immutable journals or a new database credential. Migration 0010 remains an
explicit operator operation. Supported self-host assembly, the independent isolation branch,
Windows/Mac/web Word acceptance, redistribution rights and broader file coverage remain separate
gates. Host-level runtime asset administration is trusted, as in ADR 0040.

## Alternatives and consequences

Inline HTTP execution and in-memory queues do not provide the required crash/restart boundary. A
second external broker would introduce another delivery and acknowledgement system beside the
existing execution kernel. We reuse that kernel with candidate-specific immutable manifests and
repository operations, keeping the document computation outside database transactions.

Bounded raw/final bytes live in PostgreSQL with the produced receipt so their creation is atomic.
Moving them to object storage later requires an explicit staged-object/receipt reconciliation
protocol; an object upload acknowledgement alone cannot complete a run. The current 512 KiB output
limit is intentional and refuses larger candidates. Shared service code keeps proof and product
execution aligned, while the optional profile and operator staging avoid making the experimental
engine a default application dependency. Supported packaging and broader document acceptance still
require separate work.

## HTTP contract

All routes use normal authenticated identity, origin protection, no-store responses and current
full-source authorization under `/api/matters/:matterId/reviews/:reviewId/candidate-preparations`:

- `POST` accepts `prepare-candidate-input` and returns 202 with `candidate-run-response`.
- `GET` returns the bounded `candidate-run-list`.
- `GET /:runId` returns status; `POST /:runId/cancel` cancels an active preparation.
- `GET /:runId/inspection` returns completed metadata only. It exposes hashes and lengths, never
  raw/final bytes, replacement text, full receipts, paths or an approval/download capability.

Preparation is disabled without an explicit operator profile. Authorized status, cancellation and
inspection history remain available when execution is disabled. Unauthorized resources return a
neutral unavailable response; disabled execution does not bypass authorization. There is no source
text or parser diagnostic in public errors.

## Research basis and acceptance

PostgreSQL documents that [SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html)
produces an inconsistent view appropriate for queue consumers; it is not an authorization snapshot.
Our authority reads use explicit locks and a consistent acquisition order, following PostgreSQL's
[locking guidance](https://www.postgresql.org/docs/current/explicit-locking.html). Caller-provided
operation tokens and retained intent follow AWS's
[idempotent API guidance](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).
Current authorization before replay is this project's additional disclosure rule.

Acceptance uses an owned disposable PostgreSQL cluster and restricted application role. The
independent journal matrix exercises rollback, idempotency, cross-matter disclosure, principal and
uncited-source revocation, source/proposal staleness, competing leases, expiry without a successor,
stale fences, produced recovery, cancellation/publication races, immutability and SQL privileges.
Synthetic journal receipts test storage semantics only. A distinct opt-in integration must run the
actual confined adapter from verified pinned engine assets and publish its independently validated
bytes through that same restricted repository. Existing confinement proofs, full integration and
browser regressions remain required; no retries or validator waivers establish acceptance.
