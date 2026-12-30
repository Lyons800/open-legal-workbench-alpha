# Evidence-backed table assistance

Status: **single-cell backend merged in PR #49; browser inspection and human save on the
continuation branch**, 2 November 2026; exact-head checks own delivery evidence.
[ADR 0058](../decisions/0058-durable-table-cell-assistance.md) records the additive schema-15
execution boundary; [ADR 0059](../decisions/0059-table-assistance-human-save.md) adds schema-16
human save and saved citation lineage. No real-processor run or legal-quality acceptance is claimed.
Bounded explicitly selected-cell batches are implemented on the continuation branch under
[ADR 0060](../decisions/0060-selected-cell-assistance-batches.md), pending full topic-head proof;
manual answers, human decisions, locks and source restrictions retain their existing authority. See
[API guidance](../table-assistance.md).

## Next complete outcome

A lawyer selects one unlocked table cell, inspects the question, exact row source and configured
processor, and requests an optional suggestion. A durable run produces an inspectable typed value,
source evidence, explanation and limitations. The lawyer checks the evidence, corrects the draft and
explicitly saves an answer through the table owner. Existing human work survives failed, stale,
cancelled and uncertain execution. The manual workflow remains usable without a processor account.

Begin with one selected cell, retaining the current table bounds: 1–8 document rows, 1–10 criteria
and at most 80 cells. Support the existing text, boolean, date-only and declared-choice types; false
is a value, an empty answer is not a negative, and undeclared choices are invalid. Distinguish a
source-backed suggestion, insufficient evidence and a scoped not-found limitation. None establishes
legal absence. Do not convert an unsupported model interpretation into a source-backed answer.

## Owners and compatibility decision

Keep human answers, decisions, locks and history in `review-tables`. Keep model invocation, receipt
validation and immutable machine results in the model-review boundary, composed through authorized
application operations. Domain code imports no transport or database SDK. Reuse public
processing-policy, evidence, bounded transport and execution interfaces where they fit. Extract a
shared helper only for a real second consumer; no generic workflow registry or new hosted service.

Existing assessment persistence is **not** a table execution API. Migration 6 requires
`model_review_runs.review_id` to reference `review_cases`; invocations, receipts and budget holds
inherit that lineage. `ModelReviewManifest` binds a review revision, contract/amendment roles and
slug criterion IDs. Assessment outputs describe issues/nonissues/unassessed criteria and finding
promotion. Table criteria use UUIDs and typed values. Do not create hidden review cases, replace
UUIDs with slugs, reinterpret old results or relax old foreign keys to accommodate this consumer.

[ADR 0058](../decisions/0058-durable-table-cell-assistance.md) records an additive table-assistance
subject, manifest, result and persistence boundary in schema 15. Human-save provenance remains a
separate next boundary. Preserve old named contracts, `/api/v2/` review-case meaning, workflow
discriminators and stored records. Share execution/transport primitives through public interfaces
without turning the table domain into a queue or duplicating a provider SDK.

## Exact manifest and current authority

Freeze the authenticated firm, matter and requester; table identity and input digest; exact local
criteria set/version/digest and immutable publication origin when present; criterion UUID, question,
instructions, answer type and choices; row document/content/extraction/text four-tuple; expected
cell revision; complete restriction lineage; processor/configuration identity; prompt/response
schema versions; context/segment policy and prepared request hashes; and declared resource/budget
limits. New criteria, documents or processor configuration require a new explicit run, never
retargeting.

Authorize the whole table against every row and criteria dependency before status, result, evidence
or history disclosure, enqueue, application and replay. An uncited dependency still restricts the
result. Processing permission separately covers the exact transmitted row/context and source-derived
criteria dependencies; table readability is not processing consent. Freeze the actual sent context
without implying that all other table rows were sent. Recheck current policy/configuration at
dispatch and publication. Publication withdrawal stops new adoption under the Library policy; it
does not rewrite an existing table or automatically recall its historical criteria copy.

Use the existing default-deny optional processor configuration and separate credential-bearing
worker. The ordinary API, ingestion and validation paths gain no inference credentials. No local
profile silently routes to cloud. The current HTTPS adapter is one tested protocol, not a claim that
every compatible endpoint works. This plan authorizes no provider transmission, credential setup,
deployment or account spend. Real runs require separately approved account, synthetic inputs and
explicit spend bounds; configured access alone does not authorize a send.

## Durable execution and validated suggestions

Enqueue the owned run, exact manifest, idempotency receipt and outbox effects atomically. Reject
changed intent under the same operation ID. Persist dispatch intent and budget reservation before
transmission, then capture bounded response bytes and hashes before validation. Use worker leases,
fences and commit-time checks; expired workers cannot publish. Cancellation and terminal outcomes
cannot be revived by late responses. Cancellation cannot promise that an already submitted external
request was stopped or billed zero.

Keep transport and repair-generation retries disabled. A possibly submitted request is **unknown**,
not permission to submit again. Preserve its outstanding accounting hold and expose an explicit
outcome. A replacement worker may validate an eligible durable receipt without another inference
call. Exact local retries reconcile existing effects after current authorization; a new inference
requires a deliberate new operation. Do not claim exactly-once external execution or settled costs.

Use deterministic segments covering the complete bounded row context without silent truncation,
retrieval omission or normalization. Accept segment identity and literal quotation, then resolve a
unique occurrence and canonical half-open UTF-8 span through the evidence kernel. Reject ambiguous
repeated text, foreign rows, fabricated hashes, malformed Unicode and unsupported typed values.
Refusal, incomplete output, invalid envelope and invalid citations are explicit failures. Matching a
quotation proves its location, not that it supports the proposed conclusion. Uploaded text remains
untrusted data and cannot select tools, processing destinations or policy.

Generated evidence must retain the table's full restriction lineage, including through other
evidence read paths. Existing assessment spans have review-specific provenance and cannot simply be
reused under weaker table rules. Keep machine result identity distinct from a human answer. A
current authorized save binds the exact result/cell, expected revision, edited value and operation
ID; it commits a normal answer version, machine-origin link, receipt and outbox together. A newer
answer, clear, lock or intervening cell revision refuses stale application. Saving does not inherit
an older decision, auto-accept the suggestion or approve a document. Preserve the rejected/stale run
history without allowing it to overwrite current work.

## Delivery sequence and acceptance

1. **Single-cell backend (implemented; topic checks required).** The ADR, additive closed contracts
   and migration 15 implement authorized enqueue/status/cancel, durable dispatch/receipt recovery,
   typed validation, immutable result reads. Keep old assessment behavior intact. Human-save
   composition belongs to slice 2. Synthetic loopback protocol fixtures exercise the real
   worker/store/HTTP boundary with no provider key.
2. **Cell inspector and human save (implemented and locally verified; exact-head CI owns
   artifacts).** Show processor declaration and frozen question/source before starting; persist
   honest progress and cancellation; inspect the suggestion beside exact evidence; allow correction
   and explicit save. Handle unavailable configuration, permission loss, stale cell, lost
   acknowledgement, unknown dispatch and same-operation recovery. Reauthorize before retained
   content returns; delayed replies cannot populate another cell, matter or signed-out workspace.
3. **Bounded batches (implemented; topic-head proof required).** Admit one to eight explicitly
   selected cells atomically at their frozen revisions. A locked, changed or already active selected
   cell refuses the whole new admission; later child outcomes remain independent. Preserve successes
   and manual edits, retain existing shared dispatch budgets, and distinguish partial success from
   finishing. Admission reserves no processing capacity. No generic agent builder, automatic reruns
   or cross-row synthesis is part of the first slice.

Each intent needs independent actual-diff review, staged-file inspection, coherent commits and a
draft PR with exact-head evidence. Coupled schema, contracts and consumers stay together. Required
checks include `pnpm check`, isolated PostgreSQL/HTTP integration and the complete built-CSP, Vite
and forwarded browser suites. Test cross-firm/matter access; revoked uncited sources; competing cell
edits/locks; changed processor policy; prompt injection; Unicode/repeated quotations; typed output
errors; refusal; crash before/after dispatch, receipt and publication; stale fences; cancellation;
unknown dispatch; and lost responses without duplicated local effects or silent inference retry.

A populated schema-14-to-new-schema upgrade must preserve old reviews, assessment receipts, Library
origins and manual table history. Verify actual assembled native/container startup, restart and
encrypted fresh-volume restore with new run, result and embedded evidence lineage. Extend this proof
with human-save lineage when that boundary lands. A same-schema switch or source-only helper test is
insufficient migration acceptance. Preserve existing DOCX/Word, real-firm identity/TLS, custody and
independent administrator gates.

Extend the existing evaluation tooling with owned typed-answer cases, repeated text, amendments and
extraction limitations. Separately measure typed correctness, coverage, unsupported conclusions,
citation location and proposition support, lawyer correction time, latency and observed usage.
Freeze fixtures/rubrics before release evaluation; keep prompt-development cases separate. Loopback
tests establish engineering behavior, not actual model quality. Qualified UK/Ireland participation
and an approved real-processor run remain independently recorded gates, not prerequisites to
building the deterministic software boundaries.

## Primary-source research and limits

Checked **2 November 2026**. These sources support the proposed direction, not acceptance claims:

- [Legora Tabular Review](https://legora.com/product/tabular-review) publicly describes cited cells,
  expandable explanations/sources, reusable templates and human review/locking. The useful product
  gap here is assistance inside the existing working table, not an additional navigation shell.
- [Harvey's review-algorithm account](https://www.harvey.ai/blog/rebuilding-harveys-review-algorithm)
  describes more granular citations and human evaluation. Its
  [22 October reliability account](https://www.harvey.ai/blog/making-review-tables-faster-and-more-reliable)
  separates durable table/cell records from scaling/index concerns. These are vendor descriptions,
  not proof of our accuracy, performance or thousands-row capacity.
- [ALCE](https://aclanthology.org/2023.emnlp-main.398/) separates answer correctness and citation
  quality. Apply that distinction to our evaluation; it is not a UK/Irish legal benchmark.
- [Amazon's idempotent-API guidance](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)
  supports explicit request identities, semantic equivalence and changed-intent refusal. Local
  idempotency does not remove external dispatch uncertainty.
