# Browser assessment review

The review case now contains two views: **Findings** for human annotations/decisions and **AI
assessments** for configured processing. The same case keeps their complete immutable source inputs
together. [ADR 0017](decisions/0017-browser-assessment-review.md) records the browser and read
contract boundary; the [backend guide](assessments.md) retains processing, evidence and execution
semantics.

## Work through a review

Create a review from its exact sources, then open AI assessments. A one-source case treats that
source as the contract. For a two-source case, choose the contract; the remaining input is the
amendment. Cases with more inputs cannot start this bounded assessment. No source is silently
excluded. Existing review instructions remain part of the frozen context.

Choose New assessment, enter one to ten criteria, then select an explicitly configured processor.
The form displays its model, declared processing location and data-policy reference. These are
operator declarations; they do not establish actual account controls or legal suitability. The
combined criteria/instructions limit is 12,000 Unicode code points. Review the complete disclosure
before starting. The server rejects a configuration change between the displayed fingerprint and
submission, preserving the criteria for another deliberate decision.

Without configured execution or processing approvals, the form explains the missing capability.
Findings remain available without any model account. The normal installation leaves assessment
execution disabled. Only an operator configures profiles/approvals and the separate
credential-bearing worker; browser requests cannot grant them. See
[processing permission](processing-permissions.md) and [assessment configuration](assessments.md).

## Progress and recovery

Progress shows persisted phases and times, without an invented percentage or completion estimate. An
active run can be cancelled locally. Cancellation cannot recall disclosed text, establish remote
deletion or prove zero charges. Reloading/reopening the case reads persisted progress, frozen
criteria/source roles and published results. Only the initiating person sees private run progress;
source-authorized colleagues can inspect published assessments.

A response stored before a worker restart is validated without another inference. An uncertain start
keeps its exact UUID/arguments/fingerprint for confirmation or exact retry. The interface can check
persisted requests for that identity. It never silently starts another inference. A new assessment
is a separate explicit action; an uncertain prior dispatch requires acknowledging its possible
earlier disclosure/charges. A failed or unknown run remains part of the history.

Switching between Sources, Reviews, Findings and AI assessments preserves suitable local drafts, but
rechecks authority before revealing cached content. Source/session denial clears protected results,
quotations and drafts, including hidden views. Unsent drafts live only in browser memory; they are
not saved across a full reload or copied to local storage.

## Inspect and record

Each result shows the exact criterion, outcome, explanation, limitations and saved historical
quotations. Source names, immutable extraction identities and byte ranges remain inspectable.
Extraction warnings include every input, even an amendment that the model never quoted. Matching
quotations establish exact locations; a person must assess whether the conclusions follow.

Unassessed criteria retain their limitations and cannot become findings without an evidenced
suggestion. An eligible suggestion opens an editable annotation. **Record finding** uses the current
manual review revision and records an ordinary human-authored finding plus its immutable machine
provenance. It changes no source document and approves no document edit. The subsequent
retain/dismiss decision remains separate.

A concurrent change preserves the edited draft and refreshes the review before another save. An
uncertain promotion retains its exact request for reconciliation; a confirmed save whose response
arrives after a view switch does not overwrite newer state. Persisted promotion history identifies
already-recorded findings after reload.

## API additions and limits

Authenticated reads use existing session/origin protections:

- `GET /api/v2/matters/:matterId/reviews/:reviewId/assessment-workspace` returns safe current
  processor options/readiness, the latest 200 published-result summaries with explicit truncation,
  and persisted promotion links. It requires current access to the complete case. Results and
  provenance remain readable when processing is disabled or revoked, subject to source reading.
- `GET /api/v2/matters/:matterId/reviews/:reviewId/runs/:runId/request-summary` returns the
  initiating person's frozen criteria, roles and idempotency identity. It excludes endpoints,
  credentials, raw model responses, account bindings and budget balances.
- Browser start uses the existing C POST with an `If-Match` configuration-fingerprint precondition.
  A mismatch returns `412 PROCESSOR_CHANGED` before enqueue. Existing C clients may omit this
  header; the strict C body/status/result/promotion contracts retain their prior shapes.

No migration or new runtime dependency is added for the browser milestone. The
[isolated browser matrix](development.md#browser-regression-suite) runs both a no-processor cohort
and an explicitly selected synthetic assessment cohort with the actual optional worker, owned TLS
peer and fresh PostgreSQL. Deterministic engineering acceptance does not establish a live-provider
connection, real account controls, supported firm installation or qualified UK/Ireland legal
usefulness. Those remain separate acceptance gates.
