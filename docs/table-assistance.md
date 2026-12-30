# Table assistance and human review

The backend can prepare one optional suggestion from a table's exact selected row and criterion. It
preserves human answers and records an immutable suggestion separately. The browser cell inspector
now supports processor inspection, requests, durable progress, cancellation, exact source highlights
and a separate edited human-save form. Explicit selected-cell batches are implemented on the
continuation branch under [ADR 0060](decisions/0060-selected-cell-assistance-batches.md); topic-head
verification owns delivery acceptance. See
[ADR 0058](decisions/0058-durable-table-cell-assistance.md) for authority, persistence and recovery
decisions and [ADR 0059](decisions/0059-table-assistance-human-save.md) for the save boundary.

Open a table cell and inspect Assistance beside the exact source reader. Select a processor to see
its declared model, location, policy reference and response-storage caveat before requesting. A
completed suggestion does not change the answer. Review its citations, choose **Review suggestion
for saving**, edit the typed value and supply **Your review rationale**, then **Save reviewed
answer**. A separate human decision is still required. Saved provenance records the exact result,
original cell revision, answer version and reviewer. An unassessed result remains a limitation; use
the ordinary manual answer form for an independently authored observation.

## Selected-cell batches

Choose **Select cells for assistance**, select one to eight individual cells and choose **Review
selection**. Inspect the frozen questions, row sources, revisions and common processor declaration,
then explicitly request the suggestions. A stale, locked, unavailable or already running selected
cell refuses the whole new admission. No other cells start silently.

After admission, each cell progresses independently. The batch shows real child counts, failures,
unknown outcomes and durable history. Finished means all children are terminal, not all successful.
Admission does not reserve processing capacity; existing shared processor budgets can refuse a child
at dispatch. Cancellation affects eligible unfinished children and preserves completed results and
outstanding dispatch accounting. It cannot recall a request already sent.

**Inspect** opens that exact child in the existing source reader. Review and save answers one at a
time. Save or discard dirty answer/review-note drafts before switching. An unconfirmed batch request
retains its exact IDs/body in the current tab; **Retry same batch request** reconciles it without
creating replacement work. Reload retains durable history but can discard the tab's pending command.

## Authorized API

All routes require an authenticated session and the table's complete current row/criteria source
union. Mutations retain the existing same-origin/session protections. Coordinates are UUIDs. Let
`base` be `/api/matters/:matter/review-tables/:table` and `cell` be
`base/rows/:documentVersion/cells/:criterion`.

| Method | Route                              | Result                                                                    |
| ------ | ---------------------------------- | ------------------------------------------------------------------------- |
| GET    | `cell/assistance-preflight`        | Current cell revision and non-secret processor declarations/availability  |
| POST   | `cell/assistance-runs`             | Enqueued or replayed run                                                  |
| GET    | `cell/assistance-runs`             | Bounded authorized cell run history                                       |
| GET    | `base/assistance-runs/:run`        | Durable status                                                            |
| POST   | `base/assistance-runs/:run/cancel` | Requester-only cancellation or replay                                     |
| GET    | `base/assistance-runs/:run/result` | Validated immutable result and current run status                         |
| POST   | `base/assistance-runs/:run/save`   | Explicit human answer, operation receipt and immutable result attribution |
| GET    | `cell/assistance-saves`            | Bounded exact saved-answer provenance history                             |

Batch routes use `base/assistance-batches`: GET lists authorized summaries; POST admits the frozen
selection; GET `/:batch` returns current per-cell progress; POST `/:batch/cancel` records
requester-only cancellation. Creation uses
`{batchId, operationId, profileId, configurationSha256, cells}`; each cell has
`{rowDocumentVersionId, criterionId, expectedCellRevision}`. Cancellation uses `{operationId}`. The
six new JSON schemas define exact bounds. Child IDs are server-authored. Exact committed replay
works without current model configuration while preserving current full-source authorization.

Enqueue body:

```json
{
  "runId": "10000000-0000-4000-8000-000000000001",
  "operationId": "10000000-0000-4000-8000-000000000002",
  "profileId": "configured-processor",
  "configurationSha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "expectedCellRevision": 0
}
```

Use the observed real configuration digest, cell revision and fresh UUIDs. Cancellation has only
`{"operationId":"<UUID>"}`. Reconcile a lost local acknowledgement by retrying the exact command,
not inventing a new run or operation. Source revocation still refuses replay. The JSON schemas in
`packages/contracts/schemas` define closed shapes and bounds; no secret, endpoint or prompt is
accepted from the caller.

Human-save body:

```json
{
  "operationId": "10000000-0000-4000-8000-000000000003",
  "resultId": "10000000-0000-4000-8000-000000000004",
  "resultContentSha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  "expectedCellRevision": 0,
  "value": { "type": "boolean", "boolean": false },
  "rationale": "I inspected the exact source and retained this observation."
}
```

Use the actual completed result ID, digest and its original cell revision. The server derives all
spans from that immutable result; caller-authored span IDs are refused. Changed or locked target
cells, changed result identity/digest and wrong typed values refuse saving. An identical retry
returns the original receipt/provenance and current authorized table. Any fully authorized reviewer
may save; only the initiating requester may cancel. Historical inspection and human save do not send
model requests and do not require current processing approval or processor availability.

The browser retains an unconfirmed command in the current tab and blocks competing navigation or
writes until the same request is reconciled. Reload can discard that in-memory command; current
durable run history, cell history and saved provenance remain authoritative. Never infer that a
network error means no server change committed.

`status` is queued/running/completed/failed/cancelled. `phase` distinguishes not-dispatched,
dispatching, response-recorded, validated and unknown. A completed result is still a suggestion,
including an explicit unassessed outcome. Cancellation cannot promise that a remote request stopped
or incurred no cost. Unknown dispatch is not permission to resend.

## Optional configuration

The API defaults to disabled execution and retains authorized history reads. Operators opting into
this development backend set `LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED=1` in both the API and the
existing separate `model-worker` process and supply the non-secret configured-processor descriptor
with explicit budgets and current processing approvals. Existing `LEGAL_ASSESSMENT_WORKER_MODE=1`,
restricted application role, TLS and worker lease rules still apply. No new service is needed. An
empty table-assistance catalog exposes no available processor; the explicitly opted-in worker can
still terminally reconcile pending runs for removed profiles without credentials or inference.
Existing assessment-only startup requirements remain unchanged.
[Processor configuration](processing-permissions.md) and
[assessment worker guidance](assessments.md) describe the incumbent boundary. API processes refuse
`LEGAL_MODEL_*` credentials; only the separate worker resolves its configured key. No default model,
hosted platform, live send or legal-quality acceptance is implied. The packaged manual release
refuses execution opt-in.

The adapter sends the selected criterion and full bounded row using the existing verified Responses
HTTPS transport. It disables tool use, persistence, streaming, background work, redirects and
transport retries. Publication independently revalidates stored bytes and exact unique citations.
The result retains extraction caveats and half-open UTF-8 spans, with complete table restrictions.
The normal generic evidence API cannot read pending embedded citations. An explicit human save
registers ordinary evidence with immutable table provenance, so existing source reading/manual
editing still works. Generic list/get/resolve reauthorize the complete owning table union; another
table, review-case finding or edit proposal cannot discard that lineage by reusing the span ID.

A newer edit or lock of the target cell prevents stale publication. Other-cell edits do not retarget
or invalidate the frozen source. Historical completed results remain inspectable under current
source authority. Human save requires the result's original cell revision and never retargets an old
suggestion to newer work. Later manual edits and clears preserve immutable saved provenance.
