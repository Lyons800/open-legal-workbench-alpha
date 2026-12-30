# Durable review-execution boundary

The B milestone implements manifests, queueing, invocation journals, declared budget holds, bounded
response receipts, fenced recovery and authorized status/cancel. It does not enable inference or
produce legal assessments. [ADR 0015](decisions/0015-durable-model-review.md) records the lifecycle
and compatibility decision; the [assisted-review plan](plans/assisted-review.md) retains the
remaining gates. This guide describes the preserved workflow-one boundary. The separately versioned
[assessment backend](assessments.md) implements C without upgrading legacy receipts.

## Availability

The normal API composition has no available dispatcher. A valid enqueue request receives
`PROCESSOR_UNAVAILABLE` before a run, event or hold is created. No UI button, configured synthetic
processor, production model-worker command or provider credential is introduced. Manual review and
ingestion remain available without model configuration.

The implemented application and store accept an explicit code-owned dispatcher capability. The
isolated integration composition supplies a loopback-only fixture and exercises the real worker in
separate processes. The C implementation supplies a separate version-two adapter, executable,
validation and publication boundary; see [ADR 0016](decisions/0016-validated-assessments.md).

Status and cancellation remain available after processor configuration or processing approval is
removed. They require the initiating principal's current active firm/matter authority and read
access to every frozen source, including an uncited amendment. Losing access hides job metadata as
well as content. Worker cleanup still records cancellation after authority is revoked.

## New HTTP contracts

Authenticated operations use the existing origin/session protections:

| Operation | Path                                                          | Meaning                                                                                                                                                       |
| --------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST      | `/api/matters/:matterId/reviews/:reviewId/runs`               | Enqueue with exact criteria, complete input roles, approved profile, UUID idempotency key and expected review revision. Disabled in the normal B composition. |
| GET       | `/api/matters/:matterId/reviews/:reviewId/runs`               | Up to 200 recent authorized runs.                                                                                                                             |
| GET       | `/api/matters/:matterId/reviews/:reviewId/runs/:runId`        | Current safe status.                                                                                                                                          |
| POST      | `/api/matters/:matterId/reviews/:reviewId/runs/:runId/cancel` | Fence pending/active work; repeated cancellation returns its persisted status.                                                                                |

New schemas are `create-model-review-run-input`, `model-review-run-status`,
`model-review-run-response` and `model-review-run-list`. All existing manual review schemas retain
their meaning. Requests cannot choose a processor URL, credential, subject, manifest, budget or
fence. One active run per case includes parked responses. Exact enqueue retries reauthorize before
returning the persisted identity; changed arguments conflict. A stale first request changes nothing.

The initial case must contain the complete one- or two-source set: one contract and, optionally, one
amendment. Criteria have unique IDs, with one to ten entries. The combined playbook/criterion text
is bounded to 12,000 Unicode code points. Aggregate normalized source text is bounded to 128 KiB
UTF-8 and any stricter profile cap. Inputs are never silently omitted, truncated, chunked or routed
to another processor. These are admission limits, not a provider token-context guarantee.

## Journals and recovery

The immutable manifest contains exact document/extraction IDs and hashes, roles, complete case input
hash, jurisdiction, initiating principal, criteria/playbook, initial policy epoch, processor
fingerprint, budget and prompt/schema versions. The request digest covers the deterministic owned
envelope; a future provider adapter must separately bind its wire mapping.

Dispatch intent and the budget hold commit before the transport is called. A second preparation can
never return another send opportunity. The worker reads the response incrementally, copies chunks,
enforces the configured byte cap and deadline, and stores a complete immutable receipt with its
SHA-256 digest. Incomplete, empty, oversized or interrupted bodies are not complete receipts.
Capture uses a fixed-cap buffer, rejects more than 64 consecutive empty chunks and yields to the
event loop while reading immediate chunks so deadlines and heartbeats can run. If the processor
returned a bounded request identity or normalized token usage before a body failure, a still-fenced
worker retains that metadata on the unknown invocation for later reconciliation; absence stays
unknown. A lost fence or crash can prevent that write. Late accounting reconciliation is a
subsequent operation and cannot revive terminal work.

`queued` with phase `response-recorded` means a parked **unvalidated response**. It does not contain
an assessment and is excluded from B dispatch scheduling. An expired worker with a recorded receipt
is reclaimed and parked without a new call. Dispatch intent without a durable receipt becomes
`failed` / `unknown` with `DISPATCH_OUTCOME_UNKNOWN`. A lost database acknowledgement is resolved
from persisted state rather than reclassified as permission to call again. Late stale workers cannot
publish or replace a retained receipt.

C creates new workflow-two runs and resumes their own retained receipts to validate evidence and
atomically publish results. It never converts legacy B runs. No successful assessment state exists
in B's status contract. Raw responses, manifests, endpoint details and worker leases never appear in
HTTP status, outbox payloads or ordinary logs.

## Declared budgets

Permission-only v1 catalogs continue to parse unchanged. To make a profile eligible for future
execution, an operator may add this optional field to its private descriptor:

```json
"reviewBudget": {
  "currency": "EUR",
  "reservationMicros": 100000,
  "maxOutstandingMicros": 400000,
  "maxConcurrentInvocations": 2
}
```

The values are illustrative allocation settings, not a price recommendation. Currencies are EUR, GBP
or USD. Micros are positive safe integers, the reservation cannot exceed the outstanding cap, and
local concurrent invocations are bounded to 1–16. All budget fields change configuration identity
and therefore require fresh processing approvals. A code-owned real dispatcher remains necessary;
changing a file cannot activate inference in B.

One firm/profile guard serializes holds across all configuration fingerprints. Currency cannot
change while outstanding holds exist. Reserve only at dispatch intent; there is no reservation to
release for a proved unsubmitted queued cancellation. Every inserted hold remains outstanding in B,
including an unknown call or a response with supplied token usage. There is no reset/settlement
command or claim that these settings enforce a provider's invoice. Missing usage remains unknown.

Cancellation and revocation abort the local transport as a best effort. They cannot recall remote
disclosure, prove deletion or prove zero spend. A local concurrency count cannot establish how many
uncertain requests remain active remotely.

## Operations and verification

Migration v6 is additive. It creates no processing grants and changes no original, extraction or
manual review. Apply migrations only through the existing explicit operator workflow; the server and
review worker operations do not migrate or provision identities. The application role receives only
the necessary table/column privileges; it cannot rewrite manifests, receipts or budget holds. It
remains a trusted application SQL role, not a per-user database authorization sandbox.

Run `pnpm check`, `pnpm test:integration` and `pnpm test:browser` through the existing isolated
controllers. The process tests use original synthetic fixtures and loopback HTTP with no provider
credential. They kill workers at real database boundaries and verify that receipt recovery causes
zero additional submissions. This establishes engineering recovery behavior, not legal quality,
real-provider conformance or firm deployment acceptance.

Local verification on 27 October 2026: `pnpm check` passes, including 113 compiled Node tests, 18
script/lifecycle tests, five web selection tests, 12 Python tests, 38 generated-schema checks and
the build/import boundaries. `pnpm test:integration` passes all 111 results with zero skipped;
`pnpm test:browser` passes all 21 Chromium cases. Independent architecture, persistence and
worker/transport review is clear. Draft PR #7 is based on the processor-permission branch; none of
the stacked predecessors is auto-merged. No development database migration/reseed, real inference or
deployment occurred.
