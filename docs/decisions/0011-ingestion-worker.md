# ADR 0011: Durable bounded document ingestion

Status: implemented for plaintext and text-only DOCX extraction. This is a document-ingestion
worker, not a general agent runtime or proof of model quality.

## Durable input and authority

An authenticated upload commits its immutable original bytes, initiating principal, firm, matter,
fixed document/extraction UUIDs, input hash, queued execution run and `ingestion.queued` event in
one PostgreSQL transaction. Original size remains bounded to 5 MiB. A pending upload is a job; it
does not yet disclose document/extraction metadata or create source access grants.

Only the creating principal with a currently active firm and matter membership can read or cancel
the job. Once completed, even the job receipt's filename and document ID additionally require its
current explicit source grant; revoking that grant hides the receipt from get/list/cancel. The
worker retains that subject; it never substitutes its database account as the actor. It rechecks
authoritative access at acquisition, immediately before disclosing staged bytes to the parser,
during heartbeats and before committing a result. Revoked work is cancelled and produces no
document. Browser logout ends that browser session; it does not revoke the principal or cancel
otherwise authorized background work.

Staged inputs cannot be updated or deleted through the application role, and a trigger protects
their identity and content even against accidental owner updates. Cancellation hides no retained
audit record and does not erase staged bytes. A separate authorized retention/purge operation is not
implemented in this slice.

## Worker and fencing

The separate `worker.ts` process runs one extraction at a time. Workers select eligible queued or
expired runs with `FOR UPDATE SKIP LOCKED`. The existing execution kernel owns claim, heartbeat,
cancellation, failure and completion transitions. Every claim increments the fence, including a
reclaim by the same worker identity. All state changes use the shared execution repository CAS
helper and the database clock; no browser timestamp, revision or fencing token is accepted.

The default lease is 30 seconds, renewed every 10 seconds. Parser subprocess limits remain those in
the [document service](../../services/documents/README.md), including its five-second wall limit.
Cancellation/revocation fences publication immediately; an already running bounded parser may finish
before its discarded output is collected. The subprocess remains a resource boundary, not an
operating-system security sandbox.

Only explicitly classified transient parser availability/resource failures and timeouts retry.
Retries wait one then two seconds and stop after three total claims. Malformed documents fail on the
first attempt. A crash leaves a running lease; another worker reclaims after expiry. A third crashed
attempt becomes terminal after expiry rather than receiving a fourth claim. Heartbeat uncertainty
discards the current output and leaves recovery to lease expiry.

## Atomic publication

Completion locks the current run, validates its live lease/fence and subject access, and stores the
original document, extraction, initial extraction binding and explicit creator source grant. It then
updates the execution run and job scheduling metadata and writes document/job outbox events within
that same transaction. The existing document insertion helper is shared with the repository; there
is no separate ingest-then-complete commit gap.

Preallocated version IDs and the kernel completion receipt make an exact completion retry a no-op. A
changed extraction result conflicts. A late receipt failure rolls back the document, extraction,
source grant, run transition and job update together. These are local database guarantees; no
external exactly-once effect is claimed.

## Runtime and verification

The local launcher supplies `LEGAL_DEVELOPMENT_MODE=1`. A separately composed deployment worker uses
`LEGAL_WORKER_MODE=1` and an explicit `LEGAL_DATABASE_URL`; it does not need OIDC/provider
credentials, migrate schemas or bootstrap identities. `--once` performs one acquisition cycle. The
application role needs ingestion SELECT/INSERT and UPDATE only on `updated_at`, `available_at` and
`error_code`, plus existing run revision/snapshot and artifact insertion privileges.

Isolated PostgreSQL integration tests exercise real Python plaintext/DOCX extraction, competing
workers, immutable staged data, authorization revocation, heartbeat renewal, cancellation, retry
limits, stale fences and transaction rollback. A worker process is killed after durable claim; a new
standalone worker process reclaims the lease and runs the real parser. Synthetic fixtures and
separately generated databases are used throughout.
