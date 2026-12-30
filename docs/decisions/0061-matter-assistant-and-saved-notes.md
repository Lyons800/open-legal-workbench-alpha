# ADR 0061: Source-bound matter assistance and saved notes

Date: 3 November 2026. Status: accepted implementation; topic-head verification required. Builds on
ADRs [0058](0058-durable-table-cell-assistance.md), [0059](0059-table-assistance-human-save.md) and
[0060](0060-selected-cell-assistance-batches.md).

## Context and decision

Lawyers need to ask a question of selected matter documents and keep an editable working note with
inspectable sources. A table cell, review case and conversation are different subjects. Add an owned
`matter-assistant` module with immutable question runs and an adjacent owned note journal. Reuse the
existing credential-separated model worker, verified bounded HTTPS adapter, execution leases and
response-receipt validation. Keep the modular monolith, React/Vite interface, native UI primitives,
current CSP and customer-operated deployment. No new hosted runtime or dependency is required.

The first surface is one matter Assistant workspace. A request binds one independent question to one
through four explicitly selected original/extraction versions; previous questions do not become
implicit model context. A saved request history provides resumption and exact links. This slice adds
neither autonomous tools, web research, remote conversation state nor automatic note saves.

## Exact context and evidence

Freeze firm, matter, requesting principal, operation/run UUIDs, question, complete source references
and digests, policy revision, processor configuration, budget and prompt/schema versions. Bound the
complete selected text to 65,536 UTF-8 bytes. Refuse oversized context rather than silently
selecting or truncating it. Deterministic segments retain exact Unicode, byte coordinates and
extraction identity. Questions are bounded to 2,000 characters; answer and note bodies to 12,000;
note titles to 200. Canonical wire validation and actual request-byte limits remain authoritative.

An answered result requires one through sixteen unique literal segment quotations, independently
resolved to canonical half-open UTF-8 spans. An unassessed result has an explicit reason, null
answer and no citations. A located quotation proves its location; it does not prove the proposition
or legal conclusion. Keep extraction warnings, limitations and processor disclosure visible.

The result owner independently decodes the durable original response bytes before publication and
rejects a worker-authored draft that differs. It creates result/span identities and digests at its
fenced commit. Embedded result spans do not enter the generic evidence registry, whose older reads
would lose the complete assistant source restrictions.

## Authority, execution and accounting

Authorize the complete selected source union, including uncited inputs, for preflight, admission,
status/history, result, source inspection, cancellation, note creation, revision and replay. Source
inspection belongs to the run or note owner and rechecks that union; a permitted citation document
alone is insufficient. Current authority and exact extraction identities are held through local
commits. Only the initiating principal cancels execution; authorized matter readers can inspect and
revise notes with attribution and version checks.

Commit admission, immutable intent, operation receipt and outbox atomically. Reusing an operation
UUID with changed intent conflicts. Preserve the existing fenced dispatch, exact sent-byte hash,
response journal, independent validation and bounded recovery. A possibly sent request without a
durable response becomes unknown and is not automatically submitted again. Cancellation and unknown
outcomes can retain processing reservations; UI progress must distinguish these facts.

Assessments, table assistance and matter assistance share the same profile currency guard,
outstanding reservation sum and concurrent-dispatch admission. Add the third subject to all three
owners' queries, rather than giving it a separate allowance. Reservations are declared processing
limits, not provider tariffs or guaranteed billing ceilings.

`LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED=1` opts the ordinary API and separate model worker into
this subject independently. The API never resolves model credentials. A configured profile and
explicit current processor/source permission remain prerequisites. The packaged manual release
refuses the new execution flag, including an explicit `0`; it can read retained history and edit
manual notes without sending a model request.

## Notes and human interpretation

A note is an append-only journal of up to one hundred attributed title/body versions. Create and
revise commands have principal-scoped operation UUIDs, immutable receipts and compare-and-swap
versions. Replaying a previously applied command returns its original applied-version receipt, even
after a later note revision. A stale revision conflicts; no last-writer-wins overwrite occurs.

Manual notes may have no sources and need no processor. Creating a note from an answered result is
an explicit human action with editable prose. Its origin binds the exact run, result and content
digest, original question/answer and embedded citations. The full original source set and origin
remain immutable across all later versions. The UI presents edited note prose separately from the
original answer's citations. It does not imply that changed prose has newly validated support. A new
note/source selection is required to establish a different source lineage.

## Persistence, delivery and alternatives

Migration 18 adds dedicated assistant/note records, immutable journals, constraint checks and
least-privilege grants. Migrations 1–17 and existing named wire meanings remain unchanged. Eighteen
additive wire schemas establish the new boundary; old table/review contracts are not repurposed.

Reject a hidden review case/table implementation, an unbounded chat transcript, automatic embedding
retrieval and an independent agent framework for this slice. They introduce different authority or
context semantics without being needed for selected-source questions and saved notes. Future
retrieval, conversation composition, legal sources and tools need their own explicit contracts.

Preserve genuine historical schema transitions and add original pinned schema-17 implementation
`c05e0a6b76c1ad70a9781641e60961b26ec718c2` to schema-18 upgrade/recovery. Restore exact note
versions, source/origin digests, validated response receipts, queued/cancelled/unknown runs and
retained holds. Exercise actual packaged implementations with synthetic inputs; never relabel an old
fixture as a new schema or use current repositories against a historical ledger.

## Verification and limits

Require domain/contracts, constrained-role PostgreSQL, owned HTTPS/HTTP worker and browser tests.
Cover Unicode, fabricated/ambiguous/foreign quotations, all three directions of shared accounting,
stale workers, durable receipt recovery, uncertain writes, cancellation, concurrent edits, uncited
source revocation, mismatched/late responses, sign-out, retained drafts and source-free manual work.
Inspect actual desktop/tablet/phone layouts and keyboard focus. Keep retries disabled and every test
inside its controller-owned database. Native/container/Compose consumers must preserve this state
through restart, upgrade and fresh encrypted restore.

The [primary-source research](../research/matter-assistant-2026-11-03.md) records product
references, citation and prompt-injection limits. Synthetic provider fixtures establish engineering
behavior; they do not establish live model performance, legal accuracy, qualified UK/Ireland
usefulness, native Word acceptance or independent firm installation acceptance.
