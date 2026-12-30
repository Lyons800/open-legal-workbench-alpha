# ADR 0075: Scoped document upload identity and response recovery

Date: 5 November 2026. Status: **isolated implementation; release and admission gates open**.
Depends on ADRs 0073 and 0074. Migration 26 is reserved for this relation. The live preview remains
on its previously verified release; this decision enables no route or model processing.

## Intent and ownership

A lost upload response must not cause a new original, extraction identity or job when the user
retries. Retain one immutable mapping from firm, authenticated creator, matter and client operation
UUID to one ingestion job. The composite foreign key binds the job's exact firm/creator/matter; one
job cannot acquire multiple operation identities. Update and delete are forbidden, including for the
table owner while its immutable trigger is enabled. Application privileges are only SELECT and
INSERT. Existing jobs acquire no invented historical operation identity.

The operation arguments digest has a fixed canonical field order: schema version 2, mixed wire
profile, intake profile, exact filename, MIME, original SHA/size and requested full configuration
SHA (explicit null for legacy). Server IDs, clocks and the client operation UUID are excluded;
authority and the operation UUID belong in the separate namespace. There is no content-hash
deduplication across creators, matters, firms or independently chosen operation IDs. Do not trim
filenames, normalize Unicode or silently substitute a new runtime configuration on retry.

This digest does not replace the legacy queue input digest or the PDF queue's schema-2 digest.
Legacy queue key order and completion receipt semantics remain unchanged. The existing queue owns
staging, run transitions, fences, attempt accounting, outbox and publication; do not introduce a
second execution state machine.

## Authorized replay before present capability

The internal owner snapshots closed own-data request metadata and bounded native original bytes
before pool acquisition. It authorizes the current firm/creator/matter namespace, serializes that
exact namespace using a transaction advisory lock, and rechecks authority after waiting. A hash
collision may serialize unrelated operations; all lookups still bind the complete four-part key.

For a prior operation, read the current authorized job before disclosing a receipt or argument
conflict. A completed job additionally requires current document access. Returning an old creator
receipt cannot bypass revocation. Exact intent returns the original job without inspecting current
runtime capability; changed intent conflicts. An operation reconciliation read needs only the
authorized operation UUID and no retransmitted file bytes. Missing current namespace authority
returns the existing generic access refusal, not another creator's operation metadata.

Replay is read-only and uses an authoritative statement-level access predicate. It does not take a
worker run lock after holding source policy locks. The returned internal job receipt grants no right
to read its current status, original, extraction or map; future HTTP projections must perform their
own complete current-source authorization. A missing operation stages only after the existing matter
policy lock is acquired and checked in the caller transaction.

## One transaction, no implicit retry

Only a new PDF operation inspects the explicitly supplied current runtime capability. Its requested
full configuration must match the verified owner, and availability must remain true after staging
awaits. Capability metadata is not proof of a physical runtime probe. Composition must supply the
actually probed owner and verified canonical configuration, after the complete admission gates.
Request handling never extracts the uploaded file; the existing separate worker owns extraction.

Generate reserved identities once for the newly staged operation. Commit configuration, retained
original/job, execution run, outbox and immutable operation mapping in the same transaction. Any
failure, including mapping insertion failure or observed runtime withdrawal, rolls back all of them.
A capability refusal creates no operation or attempt; a separately authorized reconciliation then
truthfully reports not staged. After commit, failed/cancelled jobs remain the same retained job on
exact retry. A new operation must be an explicit new intent, not automatic error recovery.

## Evidence and remaining gates

Owned synthetic metadata tests prove concurrent retries, changed intent, namespace isolation,
completed-grant revocation, rollback, held-await byte/scalar ownership and availability changes.
They do not establish parser execution or physical capability. The actual parser-to-queue/store
proof remains separate, as do rendered fidelity, model/legal usefulness and independent firm use.

Before release handoff, pin a genuine packaged schema-25 baseline containing the inactive PDF owner
closure. Couple registration, least-privilege preflight, current package closure, explicit 25-to-26
operator/administration support, populated adjacent upgrade, migration-failure rollback, encrypted
fresh restore and authorized operation replay after restore. Preserve every older migration and
supported historical step; do not skip directly from schema 23 or 24 to 26.

No public v2 submit/reconciliation route, capability, browser state or PDF admission is implemented
by this owner. Before those are enabled, complete the mixed-source consumer and legacy guard matrix,
exact versioned projection, frontend uncertain-response recovery and browser acceptance. The
complete original/page inspection → mixed search → selected/retrieved/conversation assistance →
page-cited notes → populated restore workflow remains the product milestone.
