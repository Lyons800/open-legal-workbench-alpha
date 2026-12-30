# ADR 0058: Durable, source-bound single-cell assistance

Date: 2 November 2026. Status: implemented backend boundary; topic-head checks own verification.
Extends [ADR 0046](0046-manual-review-tables.md),
[ADR 0054](0054-governed-firm-criteria-and-exact-adoption.md) and the
[table-assistance plan](../plans/table-assistance.md).

## Outcome and ownership

Request an optional typed suggestion for one unlocked cell. Inspect durable progress, cancel an
eligible request, recover a captured response and read an immutable result with exact source spans.
The existing table owner retains all human answers, decisions, locks and history. This backend slice
has no browser controls, answer-promotion endpoint, batch execution or automatic human-answer write.
The next slice is the cell inspector and explicit, version-bound human save.

Add the `table-assistance` domain and owned application ports inside the modular monolith. A review
case is not a table: its slug criteria, contract/amendment roles, results and foreign keys keep
their established meaning. Do not create hidden review cases or reinterpret old assessment records.
Migration 15 adds separate table runs, dispatches, response receipts, results, operation receipts
and budget holds. Preserve migrations 1–14 byte-for-byte and all existing named wire contracts. Nine
additive contracts bring the generated schema count from 140 to 149.

Share the existing bounded dispatch worker by a request type parameter, its HTTPS implementation by
a mandatory code-owned request verifier, and receipt-validation control flow through a real second
consumer. No runtime dependency, SDK, hosted orchestration service or extra executable is needed.
Both queues use the existing separate credential-bearing `model-worker` composition. Fair rotating
attempts prevent a busy queue from starving another. The ordinary API never resolves model keys.

## Exact intent and current authority

Freeze authenticated firm, matter and requester; table/input manifest; exact local criteria
version/digest and immutable adoption origin; selected question/type/choices/instructions; original
and extraction identity/digests; expected cell revision; policy epoch; processor configuration,
prompt/schema versions and budget. An adopted criteria v1 may later have a locally edited v2: retain
the original adoption lineage and bind the exact local version independently.

Enqueue requires both explicit run and principal-scoped operation UUIDs, expected cell revision and
processor configuration SHA-256. Same-operation changed intent conflicts. Preflight is an authorized
observation of cell revision and processor declarations, never a permission token. A changed profile
requires a new inspection and deliberate request; do not rebase a queued request to another model.

Authorize the complete sorted row/criteria source union for every read, enqueue, cancellation and
replay. An uncited row still restricts a result. Reauthorize processing of the transmitted row and
source-derived criteria dependencies separately. Lock source policy epochs and the table/cell
through local commits; recheck current configuration at dispatch/publication. Unrelated cell edits
do not invalidate the target's frozen manifest. A changed or locked target refuses publication.
Current fully authorized table readers can inspect history; only the initiating requester can
cancel. Inaccessible coordinates return the existing neutral unavailable response.

## Bounded execution and durable receipts

Commit run, immutable manifest, idempotency receipt and outbox atomically. Dispatch first commits
its one invocation identity, exact wire hash and budget reservation under a fenced DB-clock lease.
Both old assessments and new assistance sum their holds/concurrency under the same existing profile
guard. Cancellation after dispatch, unknown submission and unpriced responses retain outstanding
holds. Operator-declared reservations are not provider tariffs or enforced invoice ceilings.

Keep inference retries and redirect following disabled. A possibly sent request without a durable
response becomes unknown, not eligible for automatic redispatch. A replacement worker may validate
an eligible durable receipt without inference. Late/stale/cancelled workers cannot revive a run.
Unknown database acknowledgements propagate for journal reconciliation rather than being treated as
a provider failure. Predispatch attempts and receipt-validation attempts are bounded; processor
removal terminally reconciles pending work instead of permanently occupying a cell. An explicitly
opted-in table worker may perform this cleanup with an empty catalog and no model credentials.
Retain sanitized response trace/usage metadata in an immutable uncertainty journal when submission
has no complete durable response. No local mechanism promises exactly-once external effects or zero
cancellation cost.

Use the existing verified HTTPS transport with `store`, streaming and background execution false; no
tools, previous responses, conversations or remote research are permitted. The new adapter's strict
object root is `{answer: <owned discriminated output>}`. Its conservative provider schema projection
shares the original assessment conversion byte-for-byte; full canonical validation still runs
locally. Refusal, incomplete output, unexpected actions, invalid envelope and invalid usage have
sanitized failures. No raw source text, provider payload or credential enters diagnostics.

The code-owned verifier reconstructs the entire HTTP body from the exact manifest, pinned profile
and source before credential access. Hash actual sent bytes, not just the inner context JSON. The
response journal stores bounded original bytes and digest before validation. Publication re-decodes
those stored bytes independently and checks worker draft equivalence; a plausible worker-authored
semantic result cannot substitute for the recorded response. The repository authors result/span
identities, time and content digest at its fenced, authorized commit.

## Evidence and limitations

Transmit only the selected question and complete bounded selected row, not the other table rows or
questions. Deterministic segments cover every UTF-8 byte, preserving BOM, whitespace and Unicode;
refuse oversized context instead of silently truncating or retrieving an incomplete subset. Current
limits are 65,536 source bytes, 4,096-byte segments, 131,072 actual wire bytes and the configured
lower input/response/token/time caps. Existing table bounds remain 8 rows × 10 questions.

Accept either a typed suggestion with 1–8 segment/quotation citations or explicit unassessed
insufficient-evidence/not-found with null value and no spans. Boolean false is a value. Validate
real date-only values and declared choices. Resolve unique literal quotations through the evidence
kernel to canonical half-open UTF-8 offsets; reject foreign, ambiguous or fabricated citations.
Retain extraction warnings, explanation, limitations, requested/returned model, invocation, context,
manifest, response and content digests. Returned model metadata is a provider assertion, not remote
attestation. Not-found does not prove legal absence; matching a quotation proves location, not that
it supports the conclusion.

Embed immutable spans inside the fully authorized result. Do not register them as ordinary global
evidence spans, which lack the complete table restriction lineage. Generic evidence reads cannot
redisclose these result citations. Future human-save provenance must retain that union rather than
simply copying a span identifier into the older manual answer path.

## Configuration and delivery gates

`LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED=1` explicitly enables submission in the API and dispatch
in the existing model worker; absence/`0` leaves it disabled. It does not enable old API
assessments, whose `LEGAL_ASSESSMENT_EXECUTION` flag retains its meaning. Profiles need approved
exact processing policy and explicit budgets; a descriptor or authenticated cloud CLI authorizes no
live send. The assembled native/Compose manual profiles refuse the flag and remain manual
installations.

Require domain/contract tests, constrained-role PostgreSQL tests, real HTTP plus owned loopback TLS
worker tests, all existing assessment tests, `pnpm check`, fresh integration and the complete built
CSP/Vite/forwarded browser regression suites. Exercise source revocation, config changes, stale
fences/cells, receipt-versus-worker tampering, cancellation, uncertain outcomes and both directions
of shared budget admission. Synthetic responses prove engineering behavior, not model quality.

Release assembly moves to schema 15. Preserve the genuine pinned schema-14 baseline at
`edb4714b11308d409680b5392e907daaeb8b1908` and prior transition proofs. Native and Compose recovery
must preserve old Library/manual table lineage and new queued/cancelled/completed/unknown runs,
retained uncertainty metadata and holds, captured response bytes and validated cited results through
fresh restore. Run older fixture execution with the historical implementation rather than using
schema-15 queries against an old database. Container execution is verified on Docker-enabled CI
hosts. Native Word, qualified UK/Ireland legal usefulness, real firm identity/TLS and independent
administrator custody remain separate gates.

## Research

Checked 2 November 2026.
[OpenAI structured-output documentation](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)
supports the closed object root, nested union and explicit refusal/incomplete handling. This defines
one tested protocol, not compatibility with every endpoint advertising it.
[PostgreSQL 17 locking guidance](https://www.postgresql.org/docs/17/explicit-locking.html) supports
holding conflicting row locks through commit and consistent acquisition order. Our specific
authority and accounting rules are engineering decisions, verified with database races. The
[plan's product and citation research](../plans/table-assistance.md#primary-source-research-and-limits)
remains relevant; no competitor feature claim establishes our own acceptance.
