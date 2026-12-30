# Review foundations: prior design proposal

Status: proposed implementation plan, 26 October 2026. This document describes future work, not
implemented features. It complements the [complete workflow](../first-slice.md) and preserves the
[document-engine adoption gate](../decisions/0007-document-engine-adoption.md).

The manual review subset is now implemented, without this proposal's result batches or snapshots.
The [configured-review milestone](assisted-review.md) supersedes the numbered delivery sequence and
its proposed `modules/work-product` placement. Keep this document as design history; it is not an
implementation-status record.

## Smallest useful outcome

A lawyer reviews one ingested contract and an optional amendment against a short supplied playbook.
The matter workspace holds a persistent review table: criterion, finding, exact evidence,
suggestion, and human disposition. Selecting evidence opens its original historical extraction
beside the row. The review survives reload and server/worker restart. Another matter member without
every contributing source grant cannot see the review, its existence through counts, or its
decisions.

Start with manually authored findings through the same application command that validates generated
findings. This delivers a usable evidence-backed issue list and exercises the work-product boundary.
Then attach one real, explicitly configured model adapter. Do not expose a simulated model as an
available review provider. With no configured processor, manual review remains available and model
review is unavailable. Synthetic providers belong in tests.

This slice ends at a reviewed, immutable review snapshot. A finding's suggested wording is review
content, not an applied document mutation or an approved DOCX. The eventual complete workflow still
requires a validated editor and real Word acceptance.

## Minimal records and ownership

Add `modules/work-product` for pure transitions and validation. Application commands own
orchestration; PostgreSQL adapters own transactions. Reuse the current execution kernel and worker
composition; do not create a second workflow framework, event bus, generic CRUD service, or package
hierarchy.

| Record                | Minimum content and invariant                                                                                                                                                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Review                | Firm, matter, creator, created time, current revision and active result pointer. Manual annotation requires current matter membership and every input-source grant; formal approver roles require explicit persisted policy.                                                        |
| Review input manifest | Immutable contract/amendment document **and extraction** IDs and hashes; source roles; jurisdiction; supplied criterion IDs/text; playbook and instruction hashes; creator and creation time. Embed the small structured playbook here rather than building a registry prematurely. |
| Review result version | Immutable ID/hash, request manifest hash, provenance, bounded finding array and complete contributing-source lineage. A finding has an ID, criterion ID, bounded explanation, outcome and evidence references. A result cannot mutate after a human decision.                       |
| Review decision       | Append-only event bound to result version and finding ID, authenticated author, decision, reason, server time and expected review revision. Changing a decision appends another event.                                                                                              |
| Review snapshot       | Immutable result plus exact decision frontier, content hash, lineage and provenance. Completing a review creates a new version; later changes create another snapshot.                                                                                                              |

Outcomes distinguish an evidenced issue, a supported non-issue, and an unassessed criterion. A
missing clause generally cannot be established by a positive quote alone. Preserve that limitation
and reviewer uncertainty; a schema-valid citation does not prove proposition support or review
completeness. Reject unknown criterion IDs and foreign or fabricated evidence. The application
validates exact evidence against stored versions, never a provider's reconstructed document text.

Use the review snapshot as the first concrete work-product format, for example `contract-review/v1`.
Do not generalize an artifact inheritance hierarchy before a second real format exists. Keep records
sufficient to add that second format without changing historical IDs.

## Application and adapter boundaries

Publish commands around intent: `createReview`, `recordFinding`, `startReview`, `getReview`,
`recordDecision`, `completeReview`. Subjects come from authenticated context, never request bodies.
Clients submit existing input IDs; the server loads and hashes the authoritative manifest.

The persistence port must express atomic operations, not pretend that separate store calls form a
transaction:

```ts
interface ReviewStore {
  createAuthorizedReview(subjectId: string, input: CreateReview): Promise<Review>;
  getAuthorizedReview(subjectId: string, reviewId: string): Promise<ReviewView | null>;
  enqueueAuthorizedReview(subjectId: string, input: EnqueueReview): Promise<ReviewRun>;
  commitAuthorizedResult(input: FencedReviewCompletion): Promise<ReviewResult>;
  appendAuthorizedDecision(subjectId: string, input: DecisionAtRevision): Promise<ReviewView>;
  completeAuthorizedReview(subjectId: string, input: CompletionAtRevision): Promise<ReviewSnapshot>;
}
```

These are proposed semantic signatures, not wire contracts. The implementation must lock/recheck
current authority, current revision, immutable bindings and worker fence inside the commit
transaction. Queue/run/outbox creation commits together; result/run/receipt/outbox completion also
commits together. No model call runs inside a database transaction.

A narrow `ReviewProcessor` port receives the bounded authorized manifest, exact source text and an
abort signal; returns `unknown` for application validation; and declares a concrete provider/model
and processing profile. Provider SDKs stay in an adapter. Record resolved model identification,
prompt/schema/config versions, attempt and usage where returned. Bound document size, output size,
cost and time. Do not introduce retrieval, browsing, tools or arbitrary subagents in this operation.

## Failure invariants

1. **Lineage cannot shrink.** The minimum dependency set is every source supplied as context,
   including an unquoted amendment or restricted playbook. Provider citations may add precision;
   they cannot remove these dependencies. A client cannot assert a smaller lineage.
2. **Disclosure is authoritative.** Every list, count, title, result, decision, snapshot and
   evidence retrieval checks current principal/firm/matter and all input-source grants. Initially
   authorize the entire review against the intersection of its source audiences. Partial redaction
   is not implemented by hiding a few rows.
3. **Access and processing differ.** Current persisted source grants are Boolean; the action-aware
   policy kernel is not yet a complete persisted processor policy. Before external inference,
   implement explicit operator-controlled processor/region/egress permission and its negative tests.
   Signing in with Entra does not authorize inference. Test credentials do not establish tenant or
   production-provider validation.
4. **Races do not publish stale authority.** Revoke membership, principal, firm or any source before
   model disclosure and again before publication; deny commit after revocation. Recheck authority
   during long work and bound unavoidable in-flight processing. A later revocation hides retained
   results; it does not silently delete their audit history.
5. **Versions do not drift.** Concurrent decisions use CAS and report conflict. A new extraction,
   document, playbook or finding set creates another input/result version. It never silently
   retargets an earlier decision. Historical evidence still resolves its original binding.
6. **Retries do not fabricate certainty.** Fenced completions are locally idempotent; stale workers
   cannot commit. Model timeouts can have incurred processing/cost already. Record attempts and use
   bounded retries; do not claim exactly-once inference. Cancellation fences publication, even if a
   remote processor cannot immediately stop.
7. **Human disposition is not approval.** Accepting a finding records judgment on that finding.
   Export approval later binds the actual candidate bytes/hash, exact edit parameters, input set,
   destination, subject, approver, policy context and expiry, followed by current authorization.

## Reviewable implementation sequence and exit gates

1. **Foundation baseline.** Review and commit the existing tested repository, exclusions, licences
   and implementation-status documentation. Establish the intended remote and PR ownership before
   creating PRs; a local commit is not publication. Each later PR gets a clear outcome and tests.
2. **Work-product kernel and contracts.** Add immutable manifests/results and decision transitions,
   canonical hashing and bounded schema definitions. Test Unicode evidence, foreign bindings,
   unknown criteria, conflicting revisions and changed-input invalidation. Retain strict browser CSP
   and generated-schema parity. No unused generic abstractions.
3. **Persisted manual review through the actual workspace.** Add one additive migration,
   restricted-role grants, application commands, HTTP and table/detail UI. Save a real synthetic
   contract/amendment review, dispositions and snapshot. Prove reload/restart, two-identity
   inherited ACL denial, revocation, concurrent decisions, rollback and metadata non-disclosure in
   isolated PostgreSQL. Verify both Vite and built static flows in a browser.
4. **One processor and durable review run.** Add explicit processing configuration and a single
   adapter behind the same validation/commit boundary. A local protocol fixture tests malformed
   output, refusal, timeout, cancellation, stale leases, crash/reclaim and authority changes. An
   operator-authorized real run plus legal review remains a separate acceptance gate; without
   credentials, record that gate as pending. Publish no model-quality claim from synthetic runs.
5. **DOCX decision, then mutation.** Resolve the existing persistent-anchor/OpenXML export conflict,
   tracking-setting save policy, browser/CSP and full runtime redistribution checks. Keep historical
   evidence independent of engine anchors. Only after that adopt an editor adapter with exact
   editable-version/expected-text preconditions and one authoritative mutation owner. Persist a
   proposal and candidate as immutable versions; reject stale or ambiguous targets without writes.
6. **First reviewed DOCX.** Bind approval to the actual candidate, export a new document, preserve
   inherited comments/revisions, and prove cancel/retry/revocation behavior. Reopen and inspect in
   Word Windows, Mac and web and compare layout/semantics across permission-cleared fixtures. No
   Word environment is available today: record these acceptance checks as blocked, never substitute
   local OpenXML validation or LibreOffice rendering for them.

The immediately executable exit is PR 3: real source-to-reviewed-work-product behavior with no model
or editor credential dependency. PR 4 adds useful inference when explicitly configured; PRs 5–6
retain their independent document-fidelity and Word gates. This moves toward the full platform
without treating unvalidated editing as a completed capability.
