# ADR 0015: Durable model-review dispatch and response receipts

Status: implemented infrastructure boundary; real inference and assessment publication remain gated.

## Context and decision

The manual review case and processing approvals now exist. An ingestion-style retry loop would be
unsafe for model work: a lease expiring does not establish whether a processor received a request.
Keep this specific workflow in the modular monolith, sharing the existing execution kernel and
PostgreSQL transactions. No hosted runtime, provider SDK or general agent framework is introduced.

Freeze a server-derived immutable manifest with the initiating principal, current jurisdiction,
complete contract/amendment lineage, review/input hashes, criteria/playbook, initial policy
revision, processor fingerprint, prompt/schema versions and declared budget. Enqueue the manifest,
pristine execution run, unique invocation and outbox event atomically. Require an exact argument
digest for idempotent enqueue and one active run per manual case. All reads inherit the entire input
set.

Before network disclosure, one transaction verifies the live fence, current read and processing
authority, pinned configuration and immutable bindings. It reserves an integer budget hold and
records dispatch intent and the owned request-envelope digest. Only the first transition returns
dispatch work. Network I/O happens outside the transaction, without automatic transport retries.

Capture a complete bounded response in immutable storage before further work. A separate fenced
checkpoint removes the lease and parks the generic execution run as queued, with the model phase
`response-recorded`. This is an **unvalidated receipt**, never a successful assessment. B's
dispatcher excludes parked receipts; C can resume the same run for evidence validation and atomic
publication. If capture commits but its acknowledgement or checkpoint is lost, recovery inspects the
receipt.

Recovery distinguishes these cases:

- No dispatch intent: a fresh fence may prepare the one invocation.
- Dispatch intent without a complete durable receipt: mark the invocation unknown and the generic
  run failed in one transaction. Never automatically resubmit.
- A complete durable receipt: recover and park without calling the transport again.
- Cancelled or failed work: no late worker can revive it or replace the receipt.

Worker claims remain distinct from submission count. Heartbeats recheck current authority; an
uncertain heartbeat aborts locally and discards the worker's authority. Current cancellation fences
publication immediately, but cannot recall text already received remotely or prove remote deletion.

## Budget meaning

The optional catalog `reviewBudget` is an operator assertion of currency, worst-case reservation per
invocation, maximum outstanding micros and local concurrent dispatches. Every field changes the
processor fingerprint. Absence disables new review execution. Existing permission-only catalogs
retain their prior meaning and fingerprint.

Reserve at dispatch intent, when disclosure first becomes possible. Queued cancellation has no hold
to release. Serialize reservations by firm/profile, across configuration fingerprints; changing
configuration cannot reset outstanding exposure. Reject a currency change while holds remain.
Unknown, received and cancelled-after-dispatch invocations retain their hold. B has no settlement or
administrative budget-reset command. Usage absence means unknown; token counts do not establish an
invoice amount. These are declared allocation controls, not verified provider pricing or a remote
invoice/concurrency guarantee.

## Compatibility and composition

New named v1 contracts describe enqueue and safe run status; existing manual v1 contracts are
unchanged. Status contains safe identifiers, phases, times and errors, with no manifest, source
text, raw response, credentials, worker identity or fencing token. It has no generated-result
success state. C must make an explicit compatibility decision for published results rather than
silently reinterpret a receipt as success.

The normal server always composes authorized status/cancel. Its code-owned dispatcher capability is
empty in B, so enqueue returns unavailable before any mutation. An operator file cannot enable an
unimplemented adapter. The actual application/store/worker are exercised together through a
test-only loopback protocol and separate processes; that fixture is absent from production
configuration and is not a supported processor. A real dispatcher and optional worker executable
belong to C, alongside assessment validation.

## Alternatives and consequences

A general orchestration runtime adds deployment and dependency work without removing the disclosure
transaction or ambiguous remote outcome. Reusing ingestion retries could repeat a charged request.
Completing the generic run at receipt would force C to reopen a terminal run or create a second
execution identity. The checkpoint keeps one lifecycle and explicitly exposes the incomplete stage.

The conservative outcome can require human attention even when a crash happened before an actual
send. Holds can exhaust capacity until confirmed accounting is implemented. These limitations are
intentional and must remain visible; a human-authorized retry and accounting reconciliation are
subsequent operations, not implicit recovery behavior.

## Verification

Verification uses fresh isolated PostgreSQL, the restricted application role, synthetic source data
and loopback-only transport. Tests exercise atomic enqueue/outbox, argument conflicts, complete
source restrictions, competing workers/budgets, stale fences, immutable receipts, cancellation and
worker termination before/after dispatch intent and after durable receipt. The browser regression
matrix continues to cover manual work without a processor. No real processor, firm tenant, legal
quality or production installation is established by these tests.
