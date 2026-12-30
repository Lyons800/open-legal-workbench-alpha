# ADR 0060: Durable explicitly selected-cell assistance batches

Date: 2 November 2026. Status: implemented on the continuation branch; complete source and artifact
verification remains required. Extends [ADR 0058](0058-durable-table-cell-assistance.md) and
[ADR 0059](0059-table-assistance-human-save.md).

## Outcome and boundary

A reviewer deliberately selects one to eight cells in one existing review table, checks their exact
questions, row sources, revisions and common processor declaration, then requests one durable batch.
The complete selection is admitted atomically. A locked, stale, unavailable or already active cell
refuses the new request without creating other children. The cap bounds this initial workflow; it
does not increase the existing table limit or establish large-table capacity.

Each admitted cell is an ordinary source-bound assistance run. Existing workers, processor policy,
response journals, dispatch accounting, citations and human saves retain their authority. There is
no new execution worker, provider SDK, hosted service, inference retry or automatic answer write.

## Durable exact intent

Six additive closed contracts describe creation, cancellation, detail, summary, list and response.
All 153 earlier wire schemas retain their meaning and bytes. Creation carries batch and principal-
scoped operation UUIDs, the inspected profile/configuration digest and an ordered selection of
coordinates and expected revisions. Coordinates normalize as UUIDs; duplicate coordinates are
refused even if their revisions differ. Selection order is semantic intent.

Schema 17 adds immutable batches, ordered child relations and operation receipts. The code-owned
manifest freezes the exact table/input and criteria version, adoption origin, requester and profile,
and server-authored child run/operation identities and child manifest hashes. Child enqueue is
extracted from the existing owner and shared inside the batch transaction. The manifest, all child
runs, receipts and outbox commit together. Deferred integrity checks bind the full journal; source
or hash shape alone is insufficient.

Authorize the complete current table row/criteria dependency union before any batch disclosure,
enqueue, replay or cancellation. Hold policy/source authority and table locks through admission.
Recheck every child through the existing enqueue operation; never retarget stale cells. Identical
committed replay precedes current processor catalog checks but still requires current reading
authority. A changed selection or configuration under the same operation is a conflict.

## Independent progress and cancellation

Derive counts and running/finished status from current child states. Finished means every child is
terminal, not that every suggestion succeeded. Unknown is an overlapping uncertainty count rather
than an additional mutually exclusive outcome. Read child states and the cancellation marker in one
database snapshot.

Admission reserves no inference capacity or successful outcome. Child dispatch uses the existing
shared assessment/assistance budget guard; temporary concurrency or outstanding budget exhaustion
can produce an explicit BUDGET_UNAVAILABLE child failure. This slice preserves that established
behavior rather than introducing an attempt-consuming deferral loop. Reviewers see partial results
and must deliberately request new work; unknown dispatch never authorizes automatic resubmission.

Only the initiating requester cancels a batch. Lock children in stable run-ID order, cancel eligible
queued/running children through their existing owner and preserve completed/failed children. Record
the cancellation operation and outbox in the same transaction. Post-dispatch holds and unknown
outcomes survive. Cancellation cannot establish that an external send stopped or cost nothing.

## Browser and saved answers

Selection is explicit, keyboard accessible and limited to individual cells. A fixed confirmation
uses current per-cell processor declarations; no select-all or inferred unanswered-cell batch is
introduced. Saved batch history survives reload. Inspect opens the exact child run in the existing
source/cell inspector, even when a newer standalone run exists. Dirty answer and decision drafts
must be saved or discarded before switching work.

Read and command generations fence late replies. An unconfirmed mutation retains the exact command
and guards competing writes/navigation; retry reconciles that same operation. Current authority loss
evicts retained content. Cell and batch guards release only their own pending owner. Suggestions
still require individual evidence inspection, edits, rationale and explicit human save under
ADR 0059. Batch completion and cancellation never author a legal decision or artifact approval.

## Verification and release

Require fresh constrained-role PostgreSQL and HTTP checks for concurrent replay, partial failure,
mid-admission rollback, active/stale/locked selection, uncited-source revocation and cancellation.
Run the complete built-CSP, Vite and forwarded browser suites without retries, including exact child
inspection and uncertain-command recovery. Independent actual-diff and rendered reviews are
required.

Preserve the genuine historical migrations and add original schema-16 source
`147abe28b328460f18d6143c8f03bd98cbdcd8f6` as the 16-to-17 upgrade baseline. Verify pre-upgrade
human-save provenance, migration rollback, batch identities/journals and fresh encrypted restore.
Source checks do not substitute for actual assembled native/container execution. Native Word,
broader DOCX, qualified UK/Ireland usefulness and independent firm acceptance retain their existing
gates.

## Research

The [research note](../research/selected-cell-assistance-2026-11-02.md) distinguishes primary-source
support for locking and accessible selection from implementation decisions and acceptance evidence.
