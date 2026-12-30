# Configured assessments: backend boundary

The C milestone implements the optional Responses adapter, complete evidence validation, immutable
assessment publication and transactional human promotion.
[ADR 0016](decisions/0016-validated-assessments.md) records compatibility and transaction decisions.
The [browser review experience](assessment-review.md) now exposes this boundary inside each case;
manual review and ingestion continue without a processor.

## Explicit availability and credentials

The normal API leaves assessment enqueue disabled. An operator may enable the backend with
`LEGAL_ASSESSMENT_EXECUTION=1` and the private non-secret `LEGAL_PROCESSOR_CONFIG_FILE` described in
the [processing guide](processing-permissions.md). Every selected profile needs a declared
`reviewBudget` and current firm, matter and complete-source processing approvals. No default model,
processor, region or account is selected. Enabling a descriptor establishes no real-account
acceptance.

Give only the separate assessment worker its referenced `LEGAL_MODEL_*` credential variables. The
API and extraction worker refuse those variables. The parser receives no inherited credential
environment. Keep the separate API/worker environment files outside Git and restrict their OS
access. No key, token or provider body belongs in ordinary logs.

The optional executable requires:

- `LEGAL_ASSESSMENT_WORKER_MODE=1` and the restricted application-role `LEGAL_DATABASE_URL`.
- The private descriptor file and its explicitly referenced model credentials.
- Explicitly applied migration v7 and application-role grants through the existing operator
  workflow.

Run `pnpm start:assessments`. The worker never migrates or provisions identities. `--once` performs
one validation or dispatch acquisition cycle; a later cycle validates a newly retained response. The
continuous worker gives retained receipts priority. Polling defaults to 500 ms, with optional
`LEGAL_ASSESSMENT_POLL_MS` in 50–10000 ms; leases default to 30 seconds, with bounded
`LEGAL_ASSESSMENT_LEASE_MS`. SIGTERM stops claiming after the current bounded operation. A
supervisor kill recovers through the journal and lease fence, without automatically resending
uncertain work.

Use normal TLS certificate verification. Standard Node private-CA configuration is available for an
operator-owned endpoint; there is no insecure production transport switch. Redirects and automatic
network retries are disabled. Only the exact configured destination and persisted request bytes are
sent. The adapter requests no tools, remote files, conversation state, background mode or automatic
truncation.

No real-account/model connection has been validated by this implementation work. Before an
authorized acceptance run, verify the actual endpoint, model, account, region/data controls and a
defined spend limit. A mutable model alias is not a reproducibility guarantee. `store:false` alone
does not establish zero retention or UK/EU residency. See
[official data controls](https://developers.openai.com/api/docs/guides/your-data).

## New versioned API

All operations use the existing session and origin protection. The prefix is
`/api/v2/matters/:matterId/reviews/:reviewId`:

| Operation | Resource                            | Meaning                                                                                                                                                 |
| --------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST      | `/runs`                             | Create an explicitly versioned assessed run with complete contract/amendment roles, criteria, profile, UUID idempotency key and expected case revision. |
| GET       | `/runs`                             | Up to 200 recent initiating-principal runs.                                                                                                             |
| GET       | `/runs/:runId`                      | Safe current status, including completed result identity.                                                                                               |
| POST      | `/runs/:runId/cancel`               | Fence pending work; repeated/terminal calls return current safe status.                                                                                 |
| GET       | `/assessments/:resultId`            | Read the immutable assessment with current access to every input.                                                                                       |
| POST      | `/assessments/:resultId/promotions` | Record a human annotation and provenance atomically.                                                                                                    |

Promotion input is `{criterionId,title,details,expectedReviewRevision,idempotencyKey}`. Span IDs,
authors and model provenance derive from authoritative persisted records. A new named promotion
response returns the manual review detail plus a separate provenance receipt; existing manual v1
contracts are unchanged.

The legacy `/api/matters/.../reviews/.../runs` API retains receipt-only workflow-one records. It
does not expose new assessed runs, and the new API does not reinterpret old receipts. Existing
active legacy work must be cancelled explicitly before starting another run on that case. There
remains one active run per case across both versions.

Run status/cancel belong to the initiating principal and require current complete source reading.
Published assessments and human promotion are available to current source-authorized collaborators.
Removing processor configuration or processing permission does not prevent a person from stopping
otherwise readable work. Revoking any frozen source hides the entire result and progress resource,
including when that source was never quoted. The legacy evidence list/read/resolve operations apply
the same complete-source restrictions to generated spans. A generated span may be used by a manual
finding only in its originating review; this prevents copying its identity into a less restricted
case. Independently saved human evidence keeps its original source-level reading rules.

## Exact context and results

The C enqueue transaction binds the immutable common manifest to a new context, segment map, adapter
version, requested model and exact wire-request SHA-256. Segments contain the complete normalized
sources, partitioned at UTF-8 boundaries with stable identifiers and ranges. Extraction warnings
remain attached to every source. Criteria/playbook remain bounded to 12,000 Unicode code points,
aggregate normalized source text to 128 KiB or a stricter profile limit, and raw response capture to
256 KiB or a stricter profile limit. The complete serialized wire request has its own 1 MiB cap.
These byte bounds are not a guarantee of a particular model's token-context fit; automatic
truncation is disabled and an unsupported request fails.

Every criterion must appear once. Evidenced issues/non-issues require quotations that resolve
unambiguously inside their exact segments. The server creates and verifies canonical half-open UTF-8
spans; it never trusts model offsets or fabricated span IDs. Invalid evidence rejects the complete
assessment. Unassessed rows retain their explanation and any supplied limitations; they cannot be
promoted as findings. A matching quotation does not establish that the model's explanation is sound;
a lawyer must assess it.

The raw receipt remains immutable and private. A validation worker with no transport capability
claims it under a fresh fence, decodes the stored bytes and publishes result/spans/provenance,
publication receipt, run completion and outbox atomically. Body response ID, HTTP request trace ID,
invocation ID, requested model and returned model remain distinct. Usage is supplied or unknown,
never assumed zero. A restart after receipt storage performs no new inference.

Publication does not advance the manual case revision. Promotion creates an ordinary human finding,
advances CAS and retains a separate machine-origin link. It is an annotation, not approval of an
edit or certification of a legal conclusion. Exact retries return the committed receipt after
current authorization; changed retries and stale first submissions conflict.

## Remaining acceptance gates

Declared budget holds remain outstanding after unknown, failed and successful inference until
confirmed accounting is implemented. There is no budget reset/settlement command. Local cancellation
cannot recall disclosed text, prove deletion or establish zero cost. Retention/purge, real account
controls, actual legal usefulness and a supported firm installation remain separate work.

The [browser experience](assessment-review.md) now adds criterion entry, processor disclosure,
progress/cancel, assessment inspection and explicit promotion. Engineering verification uses owned
synthetic sources, a fresh database, verified loopback TLS and separate real executable worker
processes. No live model account or client documents are used. Passing these checks establishes no
UK/Ireland legal competence or frontier-quality claim.

## Verification record

Local verification on 27 October 2026 passes:

- `pnpm check`: formatting, strict compilation, lint, pure-domain dependency boundaries, browser
  types, 51 generated contracts, web build, 145 compiled Node tests, 18 script results, five browser
  selection cases and 12 Python extraction tests.
- `pnpm test:integration`: 124 results, zero skipped, using fresh disposable PostgreSQL. Includes
  the actual optional worker executable against owned verified loopback TLS, receipt-only restart,
  publication/promotion rollback, lease expiry and current complete-source restrictions.
- `pnpm test:browser`: all 21 Chromium cases across built CSP, Vite and forwarded localhost.

Independent review of the final actual diff is clear. Implementation is commit `ebac5d2`; the
separate delivery record and exact-head hosted checks are on draft PR #8, stacked on #7 at
`b7f5d5aa85ca6ed009fa2813c2ff1f8e44d7cb96`. No real-provider/account or legal-quality acceptance is
implied. The development database was neither migrated nor reseeded.
