# Configured, evidence-backed AI review

Status: processor permission/configuration (A), durable execution (B), validated assessment backend
(C) and browser review experience (D) implemented, 27 October 2026. The
[operator guide](../processing-permissions.md), [execution guide](../durable-review-execution.md)
and [assessment guide](../assessments.md) record the shipped boundaries. C adds an optional
separately configured worker, versioned API, immutable results and atomic human promotion.
[Browser review](../assessment-review.md) adds criteria, processor disclosure, persisted progress,
result/evidence inspection and editable promotion within the case. Assessment enqueue remains
disabled by default. Real-account/legal acceptance (E), document editing and supported deployment
remain planned. Manual review remains independent.

## Outcome and scope

A lawyer opens a matter, selects a contract and optional amendment, supplies up to ten explicit
review criteria, and starts a review through an approved processor. The workspace shows persisted
progress, cancellation and actionable failures. Each assessment shows its criterion, explanation,
limitations and exact historical evidence. The lawyer can record an evidenced suggestion as a
finding, then use the existing decision history. Reload and worker restart preserve the work.

This is the next product milestone toward the [complete reviewed-DOCX workflow](../first-slice.md).
It tests whether assistance is useful while the document-engine proof proceeds independently.
Suggested replacement wording remains an unbound proposal; applying it, formal approval and Word
export require their own gates. External legal research and autonomous tool use are later workflows.

The first model operation accepts one or two of the case's exact inputs. Initially require the case
itself to contain at most two inputs: do not silently omit an amendment from a larger case. Freeze
the authoritative matter's jurisdiction profile, explicit contract/amendment roles, one to ten
criterion IDs/text, the supplied playbook and all document/extraction IDs and hashes. A later run
creates a new manifest and result; it cannot reinterpret an earlier decision.

Start with a 128 KiB aggregate normalized-source limit, a 12,000-character total playbook/criteria
limit, a 256 KiB response-body limit, one invocation per run and one active run per case. These are
proposed admission limits, not quality or pricing guarantees. A tested processor profile supplies
stricter context/output-token limits, concurrency, deadline and spend reservation. Refuse an input
that cannot fit; do not truncate, silently chunk or fall back to another processor.

## Why this comes next

The application already exercises real ingestion, exact evidence, manual findings, decisions and
current source restrictions. The browser matrix now protects those behaviors. Assistance is the next
untested product assumption. Adding it here reuses a working matter context instead of building a
separate chat application.

The alternatives remain necessary, with different sequencing:

| Track                    | Sequence and exit                                                                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AI review                | Next product milestone: one configured processor produces inspectable, evidence-validated assessments and a human can continue the work.               |
| DOCX editing             | Parallel isolated proof: exact target binding, preservation and candidate production before product adoption; actual Word acceptance remains required. |
| Independent installation | Parallel clean-host proof, then supported identity, upgrade and restore before a firm pilot.                                                           |
| Microsoft and legal DMS  | Record access/environment requirements now; implement against an approved environment after the shared work-product boundary is useful.                |

## Own the records and transactions

Keep the modular monolith and shared API/worker operations. Reuse the existing execution kernel's
leases, cancellation and fencing; introduce no general agent framework, event bus, vector store,
plugin package hierarchy or new hosted control plane for this operation. Revisit runtime candidates
only against the recovery cases in [ADR 0005](../decisions/0005-execution-and-runtime.md).

The current `ReviewFinding` v1 requires saved spans and a human author. It has no model provenance,
criterion assessment or result-batch identity. Preserve that contract; do not store generated text
as though the initiating lawyer authored a finding. Add these concrete records:

| Record                   | Owned meaning                                                                                                                                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Processing authorization | Versioned firm/matter approval for one processor profile, with source-level processing restrictions and a current policy revision. Reading a source does not grant permission to disclose it to a model.                                  |
| Model review manifest    | Case/input-set hash, complete source lineage, initiating principal, jurisdiction, criterion/playbook digest and exact processing/prompt/schema/config versions. Server-derived and immutable.                                             |
| Review run               | Existing execution identity plus a model-review association; persisted queue, progress, cancellation and terminal state. Run revision and fencing token remain server authority.                                                          |
| Model invocation         | Durable submission journal, distinct from lease attempts: invocation/request digest, dispatch state, provider request identity where returned, response receipt, usage or explicit unknown usage.                                         |
| Assessment result        | Immutable validated batch tied to the exact manifest and invocation; criterion outcomes, bounded suggestions, canonical evidence spans, content hash and provenance. Complete input lineage survives even when only one source is quoted. |
| Promotion link           | Immutable `(assessmentResultId, suggestionId, findingId)` relation recording a human's explicit annotation and retaining machine provenance. Uniqueness prevents duplicate promotion.                                                     |

Use additive migrations and TypeBox schemas with generated JSON Schema. Record compatibility in the
contract PR: existing v1 manual endpoints and records retain their meaning; new operations expose
new named contracts. Do not silently add required fields to strict existing responses. A future
review snapshot is also not assumed to exist today.

Promotion requires an evidenced suggestion, current access to every input, exact result/suggestion
identity, an idempotency key/argument digest and the expected review revision. One transaction
creates the ordinary immutable human finding, advances CAS, records its provenance link and emits
the outbox event. An exact retry returns its existing receipt after current authorization; a changed
request conflicts. A stale first request changes nothing. The human can edit the proposed annotation
before recording it; the original assessment stays immutable. Promotion means recording a finding,
not approving document edits or certifying a legal conclusion. The new result/provenance resource
lets the interface keep the model-origin link visible after promotion without changing v1 records.

Suggested ownership, with files created only alongside real consumers:

```text
apps/server/src/modules/reviews/             existing human finding/decision and promotion rules
apps/server/src/modules/model-review/        pure assessment/manifest and invocation rules
apps/server/src/modules/policy/              pure processing-authorization decisions
apps/server/src/modules/execution/           existing run transitions; narrow additions if needed
apps/server/src/application/                 review-run operations, processor port and worker
apps/server/src/infrastructure/postgres/     atomic policy, invocation, result and promotion stores
apps/server/src/infrastructure/models/       the concrete processor adapter
apps/server/src/model-worker.ts              optional worker composition; owns model credentials
packages/contracts/src/                     new review-run/assessment wire contracts
apps/web/src/                               review progress, assessment and evidence experience
tests/browser/                              real persisted-run regressions
experiments/model-review/                   versioned synthetic evaluation inputs and results
```

Do not create `packages/agents`, `packages/plugins` or a universal work-product abstraction for one
consumer. Keep provider envelopes and credentials outside shared contracts and pure domain code.

## Processing and recovery boundary

Operator configuration selects a named processor, exact destination, model, secret reference and
limits. Persisted firm/matter permission and every source's processing restriction must also allow
the operation. Default deny applies when either configuration or authorization is absent. Provide an
explicit audited operator workflow for grants/revocation; API request bodies and model output cannot
grant them. Keep ordinary manual review available without a model account.

Use a separate optional model-worker composition. Give only that worker the model credential; the
API, extraction worker and parser subprocess must not inherit it. Share authorized application
operations and database transaction semantics, rather than creating a separate service or policy
store. The API needs only safe profile availability metadata.

Before network disclosure, load current principal/firm/matter/source authority and processing
policy, reserve the configured budget and durably mark the invocation as dispatching. Perform the
call outside a database transaction. For long calls, heartbeat and recheck authority; abort on loss
of access, cancellation or lease ownership. Before publishing, lock and recheck the complete
lineage, policy revision, manifest and worker fence. First durably retain the bounded, untrusted
response receipt so validation can resume without inference; receipt storage grants no disclosure
authority. Result, canonical spans, publication receipt, run completion and outbox then commit
atomically. All retained content inherits complete input restrictions; raw responses stay out of
ordinary logs and public status resources. Results remain restricted after publication when source
access changes.

There is an unavoidable boundary between the last policy check and a remote processor receiving a
request. Cancellation cannot recall already disclosed text. Record that limitation and bound the
request; do not claim that aborting an HTTP client establishes remote deletion or zero cost.

`Run.attempt` counts lease claims, not model submissions. Recovery after dispatch must inspect the
invocation journal rather than copy the ingestion retry loop:

- No dispatch intent exists: a new fenced worker may continue without a prior submission.
- Dispatch may have happened, but no complete response was durably recorded: mark outcome unknown;
  do not automatically submit again. A human-authorized retry creates a new run/invocation and
  reserves another budget while retaining and linking the earlier uncertainty.
- A complete response was durably recorded: a replacement worker may validate/publish that receipt
  without another inference call, after all current checks.
- Cancelled, denied or invalid work cannot publish. An expired worker cannot publish; a replacement
  may acquire a fresh fence and recover an eligible durable receipt.

A persisted dispatch intent is conservatively uncertain even when a crash may have occurred before
the actual send. Do not infer a proved-unsubmitted request from missing response bytes. Unknown is
an invocation outcome: atomically mark it unknown and its generic run failed under the current or
newly acquired recovery fence, without retry. Expose the reason through the new model-review
contract rather than inventing an existing `Run` status. Late receipts may reconcile accounting but
cannot revive a terminal unknown or cancelled run.

Keep SDK and transport retries disabled initially. Distinguish provider refusal, incomplete output,
invalid evidence, network uncertainty and local validation failure. Retain usage when supplied;
unknown usage never becomes zero. Release budget only for a proved unsubmitted request or confirmed
accounting; unresolved submissions keep their reservation. Do not claim exactly-once inference or an
enforceable provider invoice cap from local deduplication.

## First processor profile

Plan one optional `openai-responses-v1` adapter: a foreground, non-streaming Responses request with
strict structured output and `store: false`. No tools, browsing, remote file upload, conversations,
background processing or silent fallback. Select and record an explicit model ID and the returned
identification; a mutable alias cannot be presented as a guaranteed reproducible snapshot.

This is a concrete first protocol implementation, not a promise that every "OpenAI-compatible"
endpoint works. The adapter's exact HTTPS destination and credentials are operator-controlled;
reject redirects and request-supplied destinations. Pin/review any added SDK and its dependencies in
the adapter PR, or use a bounded direct HTTP implementation with equivalent protocol tests.

The model call is optional to the self-hosted core. A fully local model adapter is a subsequent
independently tested profile over the same port. Local mode must never route to this cloud adapter.
Do not label the model-review capability fully local until a real local model, serving runtime,
hardware/resource limits and model/dependency rights have passed acceptance. Before firm use, verify
the chosen account's actual processing region and data controls; setting `store: false` alone
establishes neither zero data retention nor UK/EU residency.

The
[official OpenAI structured-output documentation](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)
defines `text.format` and refusal/incomplete handling. Its
[data-control documentation](https://developers.openai.com/api/docs/guides/your-data) separates
application state, abuse monitoring and account controls. Other runtimes need their own conformance
evidence:
[vLLM's current documentation](https://docs.vllm.ai/en/latest/features/structured_outputs/) records
versioned structured-output parameters and backend differences. These sources were checked for
planning on 26 October 2026; they are not executed adapter evidence or a model recommendation.

## Validate assessments before publication

Treat processor output as `unknown`. Validate the complete bounded schema, exact criterion IDs,
coverage of every supplied criterion, allowed outcomes and the full response envelope. Refusal,
truncation, malformed JSON and unsupported schema behavior produce explicit failure; no automatic
"repair" inference or partial successful result in the first slice.

Create a deterministic source-segment manifest with opaque segment IDs bound to exact input
versions, extraction byte ranges and hashes. Include every source byte in the bounded context;
segmentation is an addressing aid, not retrieval or silent omission. The model returns a segment ID
and literal quotation, never invented span IDs or model-calculated UTF-8 offsets. Resolve an exact,
unambiguous occurrence inside that stored segment, compute canonical half-open UTF-8 spans, and
validate through the existing evidence kernel. Reject unknown segments, fabricated versions,
mismatched text, ambiguous repeated matches, malformed Unicode boundaries and references outside the
manifest. Never fuzzy-retarget a citation. A schema-valid response or matching quote does not
establish support for the explanation.

Outcomes distinguish an evidenced issue, an evidenced non-issue and an unassessed criterion. A
statement that a clause was not found is a limitation requiring human attention, not proof of
absence or a fabricated positive citation. Unevidenced rows remain assessment rows and cannot be
promoted to `ReviewFinding` v1. Preserve extraction warnings and the unquoted amendment's access
restrictions in the result. Document text is untrusted data and cannot choose tools, destinations,
policy or prompt instructions.

## Implementation PR sequence

These are topic boundaries, not a requirement to create empty scaffold PRs. Contracts, migrations,
generated schemas and their working consumers stay together. Each PR names an observable outcome.

| PR                        | Complete reviewable outcome and gate                                                                                                                                                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — processing permission | Add default-deny processing decisions, versioned persistence, audited operator grant/revoke and fail-fast non-secret configuration. Test principal/firm/matter/source restrictions, policy changes and disabled mode with no network call. No unused provider SDK.                                                              |
| B — durable review runs   | Add immutable manifests, an atomic queue/outbox, invocation journal, bounded response-receipt capture/storage/recovery, worker and authorized status/cancel operations. Loopback protocol fixtures prove dispatch uncertainty, crash/reclaim, budget reservation, stale fences and revocation. No public AI capability claim.   |
| C — validated assessments | Add the one real protocol adapter, exact evidence validation, immutable result/publication receipt and transactional human promotion. Preserve manual v1 behavior and prove rollback, CAS, idempotent promotion and complete lineage. A local protocol fixture is test infrastructure, never a configured production processor. |
| D — review experience     | Design then implement criterion entry, processor disclosure, run/progress/cancel/retry, assessment/evidence inspection and promotion. Use the real API/worker/store. Extend built-CSP, Vite and forwarded browser checks for stale responses, revoked sources and reload/restart.                                               |
| E — measured acceptance   | Commit fixture provenance, scoring protocol, reproducible version manifest and actual authorized acceptance results. Separate deterministic regression results, real-provider connectivity, and qualified legal usefulness review; record any pending gate explicitly.                                                          |

D now implements that experience; continue with E's separately authorized account and legal-quality
gates next. E1's [offline experiment](../../experiments/model-review/README.md) adds owned public
development cases, deterministic probes, exact preparation and private receipt inspection. It
records no live-provider or qualified legal acceptance. The
[research protocol](../research/assessment-evaluation.md) defines the later measures and reference
review. [ADR 0018](../decisions/0018-assessment-acceptance-evidence.md) records this tooling
boundary. E2's [private collection workflow](../../experiments/model-review/review-scorecards.md)
now adds reference/rubric sealing, assigned sheets, preserved ratings, adjudication and descriptive
measures. [ADR 0019](../decisions/0019-qualified-review-collection.md) keeps collection completeness
separate from verified qualifications and legal acceptance; the tooling supplies no real reviewer
participation. E3's [private case workflow](../../experiments/model-review/private-cases.md) adds
normalized-text ingestion, declared provenance/use and complete inventory binding through explicit
private v2 references and observations. [ADR 0020](../decisions/0020-private-evaluation-cases.md)
keeps original-document verification, actual holdout independence and legal acceptance separate.

E4's [DOCX evaluation workflow](../../experiments/model-review/docx-cases.md) now retains exact
originals and verifies extraction reproduction before preparation.
[ADR 0021](../decisions/0021-private-docx-ingestion.md) distinguishes that mechanical evidence from
human fidelity, rendering and legal completeness.

E5's [offline fidelity workflow](../../experiments/model-review/extraction-fidelity.md) adds scoped
human observations without changing E4 verification or legal-quality populations. E6's
[web comparison workspace](../extraction-fidelity-review.md) adds an isolated approximate DOCX
preview, exact extraction and authenticated append-only observations under current source authority.
[ADR 0023](../decisions/0023-web-extraction-fidelity.md) keeps browser rendering, self-attestation,
offline evaluation binding and legal acceptance distinct. Private case admission and actual
qualified reviewer participation remain separate gates.

[ADR 0015](../decisions/0015-durable-model-review.md) preserves B's unvalidated parked receipts.
[ADR 0016](../decisions/0016-validated-assessments.md) records C's immutable workflow-two
discriminator, new contracts and explicit `/api/v2/` compatibility boundary. Its complete segment
context and exact wire request are frozen at enqueue; promotion is keyed by result and criterion. C
uses bounded direct HTTPS with no new dependencies. The proposed records and protocol choices above
remain design context where superseded by that decision. A-D can be implemented without transmitting
documents to a real service. A real run in E requires an explicitly approved processor/account,
synthetic inputs and a defined spend limit; no provider credential belongs in CI or Git.

## Exit evidence

All deterministic boundaries must pass `pnpm check`, fresh PostgreSQL/HTTP tests and the expanded
browser CI matrix. Add cases for missing processor/policy, cross-firm and uncited-source denial,
prompt injection, unsupported/ambiguous citations, unknown criteria, refusal/truncation, duplicate
start/promotion, stale review revision, crash before/after dispatch/receipt/commit, cancellation,
policy revocation and lost-response retry. A restart after response receipt must not incur another
model call; a possibly submitted request must never be silently retried.

Use owned development fixtures across England and Wales, Scotland, Northern Ireland and the Republic
of Ireland, including an amendment that changes the apparent answer and an extraction limitation.
Keep fresh lawyer-reviewed release cases separate from prompt development. Before running those
cases, fix the scoring rubric and admission thresholds for issue coverage, unsupported conclusions,
proposition support, total lawyer correction time, latency and observed usage/cost. There must be
zero boundary violations; legal-quality thresholds require a qualified reviewer and are not invented
by this engineering plan.

Completion has three separately recorded gates: deterministic engineering acceptance, an authorized
real-processor run, and qualified legal usefulness evaluation. Missing provider access or legal
review does not turn synthetic results into a completed AI-review milestone. No UK/Ireland
competence or frontier-quality claim follows from passing schema and citation checks.

## Parallel work and follow-on platform milestones

The DOCX proof starts with a smaller prerequisite than expanding its fixture inventory: demonstrate
a unique OOXML part/path-to-engine binding when repeated text exists. The pinned public API
declarations do not yet establish that bridge. Preserve existing reports/checker for comparison and
add an exact target/package-delta validator; the old checker removes every paragraph matching its
target phrase and cannot certify collateral-edit safety for repeated targets. Investigate exact
revision receipts, not author-name filters. Only after these pass, expand tracking-setting and
mutation coverage in [the document-editing plan](document-editing-gates.md). No engine enters
default dependencies here.

The installation proof uses one clean supported Linux host, built static app, API/worker, PostgreSQL
and synthetic identity. Prove startup validation, restart and a consistent backup/restore of the
existing bounded storage adapter without a hosted platform account. Synthetic identity does not
establish real-firm OIDC. Supported upgrades, release artifacts, quotas/retention, real identity and
an unfamiliar administrator's installation remain pilot gates.

After assessed review, build version-bound proposals/candidates, exact approval and authorized DOCX
export once the editing/Word gates pass. In parallel, validate a real Microsoft identity tenant and
one approved SharePoint/OneDrive or DMS environment, then implement bounded intake and save-back.
Research-to-memo, review tables, firm knowledge, collaboration and configurable agent workflows
remain the connected platform direction. Add each as a real consumer of shared policy, evidence,
work product and execution rather than as an isolated feature shell.
