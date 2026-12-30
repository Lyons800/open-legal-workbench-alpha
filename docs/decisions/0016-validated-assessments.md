# ADR 0016: Versioned assessment publication and human promotion

Status: implemented backend boundary; real-account and legal-quality acceptance remain separate.

## Context and compatibility

ADR 0015 intentionally parks unvalidated responses. Its strict status contract cannot represent a
completed legal assessment. Keep those workflow-one records, routes and contracts unchanged. New
assessment runs are born with an immutable `workflow_version=2` discriminator and use explicit
`/api/v2/` routes and new named contracts. Legacy lookups, lists and worker claims select only
workflow one; C never upgrades or silently reinterprets its receipts.

Keep the immutable common `ModelReviewManifest` as the source/criterion/processor identity. Every C
enqueue transaction additionally freezes an `AssessmentContext` bound to that manifest hash,
complete source versions, extraction warnings, deterministic segment policy and context hash. It
records the adapter version, exact UTF-8 request hash and requested model. Dispatch recomputes and
verifies these bindings before atomically recording intent and reserving budget. The transport sends
the recorded bytes without rebuilding them.

The new prompt version is `contract-review-segments-v1`; the generated response schema is
`criterion-assessments-v1`. Each source is partitioned into at most 4 KiB segments at valid UTF-8
boundaries, with no trimming, omission or overlap. Segment identifiers bind their exact ranges and
hashes to the original manifest. Segmentation provides addresses, not retrieval or selective
context.

## Optional protocol and execution

Implement one direct HTTPS Responses adapter without introducing a provider SDK or hosted control
plane. It sends a foreground non-streaming request with strict structured output, `store:false`,
`background:false`, no tools and disabled automatic truncation. The operator selects the exact
endpoint and model. Reject redirects, mismatched request hashes and unexpected protocol fields
before credential access. There are no automatic network or repair-generation retries.

The API loads only non-secret processor descriptors. An explicit availability flag enables the new
backend enqueue operation; it is off by default. Model credentials belong only to the separately
launched optional worker. The ordinary API and ingestion worker refuse inherited `LEGAL_MODEL_*`
variables. Parser subprocesses retain their existing minimal environment.

The dispatcher stores a complete bounded raw response and actual HTTP status before validation. The
validation worker has no inference transport or credential capability. It can claim a durable C
receipt after restart and finish without another model call. Refusal, incomplete output, provider
error, invalid assessment or invalid evidence become explicit terminal failures while preserving the
raw receipt and unresolved budget hold. A database acknowledgement failure is reconciled from
persisted state rather than classified as permission to resubmit.

Official Responses documentation supplies the protocol fields; the adapter implements only this
tested subset. Schema adherence does not establish legal correctness. `store:false` does not
establish zero retention or a processing region; actual account controls remain an acceptance gate.
[Responses reference](https://developers.openai.com/api/reference/typescript/resources/responses/methods/create),
[structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses),
[data controls](https://developers.openai.com/api/docs/guides/your-data). Checked 27 October 2026.

## Evidence and publication

Validate the entire bounded response envelope and the owned assessment schema. Require every
criterion exactly once, reject tools and unexpected output types, and distinguish reasoning metadata
from the one completed assistant answer. Keep the returned model, body response ID, HTTP request
trace ID and invocation ID distinct. Body usage is recorded as supplied or unknown; it never implies
zero cost and does not mutate the immutable raw receipt.

An evidenced issue or non-issue requires canonical evidence. The model supplies a segment ID and
literal quotation. Resolve exactly one occurrence inside that frozen segment, compute half-open
UTF-8 offsets, then verify through the existing evidence kernel. Unknown segments, foreign versions,
ambiguous repeated quotations and malformed Unicode reject the whole result. Unassessed rows remain
limitations and cannot become findings. Exact quotations alone do not prove the explanation follows
from the evidence.

One transaction reauthorizes the complete source set, current processing policy, configuration and
worker fence; decodes the authoritative stored receipt again; and creates canonical spans, immutable
result/provenance, publication receipt, execution completion and outbox event. It refreshes database
time after awaited writes: an expired fence rolls the entire transaction back. Publication does not
advance the manual case revision. An exact lost-ack retry returns the committed result after current
authorization; changed arguments conflict.

Results inherit every source restriction, including an uncited amendment. Generated evidence spans
inherit the same complete source set in legacy evidence reads and may be reused by findings only in
their originating review. This prevents laundering generated selection metadata into a less
restricted case. They preserve extraction warnings and the full manifest/context binding. Public run
status contains safe progress and result identity, never raw responses, endpoints, credentials or
worker fences.

## Human promotion

A source-authorized person may promote an evidenced suggestion using its exact result/criterion,
edited annotation, expected manual review revision and UUID idempotency key. Processing grants are
not required to record a human annotation. The existing manual finding transaction, case CAS,
immutable machine-provenance link and outbox commit together. Exact retries reauthorize before
returning their receipt; changed arguments and stale first requests change nothing. Concurrent
promotion cannot create duplicate findings for one result/criterion.

The manual `ReviewFinding` v1 keeps its original human author and shape. The separate promotion
resource retains model provenance. Promotion records an annotation; it approves no document edit and
certifies no legal conclusion.

## Alternatives, limits and verification

Extending B's strict status enum would change an existing contract. Mapping completed assessments
back to queued receipts would misrepresent their state. A separately versioned workflow keeps both
meanings explicit while reusing the same authorization, execution and transaction boundaries.

No browser assessment experience is introduced here. Supported local inference, firm deployment,
account acceptance, retention/settlement operations and qualified legal usefulness remain gated.
Successful or failed calls retain declared budget holds until confirmed accounting is implemented.

Verification uses synthetic inputs, an owned certificate and loopback HTTPS, fresh PostgreSQL,
separate worker processes and the existing browser regression matrix. Tests cover version isolation,
Unicode/ambiguous evidence, refusal/incomplete/error envelopes, receipt-only recovery, stale fences,
publication rollback and promotion idempotency/CAS/revocation. These tests establish engineering
behavior, not a successful real-provider run or legal quality.
