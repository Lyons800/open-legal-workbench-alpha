# Personal Tasks and My work delivery

Date: **29 October 2026**. Topic: `feat/legal-work-tasks`. Exact base:
`820f1cdd44b3d623911d1342b445b89a7b33dd1d`, the head of draft PR #35. This is an additive workspace
milestone, not a combined self-host release or general document-editor acceptance.

Implementation commit: `23c93f06fb8f4d2ed40c15155c472d980e50d7cc`. Delivery/plan evidence follows in
a separate commit.

## Delivered behavior

My work gathers the current person's authorized tasks across matters; matter Tasks provides a
focused queue and exact links. Users create a task, save instructions and a date-only due date,
change human status, complete and reopen it. A review subject binds the server-derived immutable
input digest. All contributing source restrictions govern the entire task, including uncited inputs.
Matter, owner and subject remain immutable. No team assignment, reminders or model calls are added.

The pure Tasks module owns task policy. Authorized application operations and a PostgreSQL adapter
own current access, locking and persistence. Migration 12 adds current rows, immutable revision
events and operation receipts with constrained application-role grants. Updates use compare-and-swap
revisions. A successful write atomically records its event, receipt and existing outbox event.
Replay requires current authority, returns the original applied revision beside current task state,
and cannot repeat the effect. Conflicting identifiers are serialized without disclosing another
owner's or source-hidden record. Database checks explicitly reject missing identity/subject fields.

Six additive wire schemas bring the generated inventory to 101. Browser validation remains CSP-safe
and shares full calendar-date validation with Node. Title normalization trims only the title;
instructions retain exact text. Queues authorize before the 100-row bound; filters apply to loaded
rows, further authorized results are disclosed explicitly, and older exact links remain usable. The
1,000-revision limit preserves reading and exact replay at capacity.

The browser freezes uncertain command arguments in memory, blocks competing task/navigation actions,
and offers exact retry. Source/session revalidation precedes retained-draft redisclosure; late reads
and acknowledgements cannot restore evicted content. A persistent shell leave-warning listener
survives temporary hiding of the task subtree during access checks. Transport settlement clears
local busy state even while hidden, preserving the exact unresolved command for authorized retry
instead of publishing a stale acknowledgement. React documents that Activity preserves state while
cleaning up Effects when hidden; visibility is therefore unsuitable as transport lifetime.
[React Activity reference](https://react.dev/reference/react/Activity). This does not make
unacknowledged intent durable across reloads or guarantee native browsers display a warning. Human
completion has no effect on review decisions, assessment promotion or document approval.

## Verification

Final local acceptance passed: `pnpm check` covers formatting, builds, dependency boundaries,
contract generation and **357 tests** (212 Node unit, 86 script, 37 browser-model/routing and 22
Python). `pnpm test:integration` passed **192 tests** with no skips. The full `pnpm test:browser`
passed **197 tests**: 138 main, 15 assessments and 44 candidates, with zero skips, unexpected
failures or flaky results; retries remain disabled. The main cohort includes 31 new task checks
across built CSP, Vite and forwarded localhost. Eight targeted recovery/history checks also passed
after the reviewed lifecycle fixes. Interrupted or resource-failed earlier runs are not counted as
acceptance.

Independent review of the actual staged implementation returned no remaining findings. A fresh
visual reviewer returned **ship** at the nine-capture/source scope, with a separate documenter
recording the incumbent design and limits in the
[finish record](../apps/web/.impeccable/tasks-finish.md). Reviewed screenshot bytes are retained
with a SHA-256 manifest under `.artifacts/legal-work-tasks-reviewed/`. No stock-inspector or
complete accessibility-audit pass is claimed. Remote CI is checked separately at the final draft PR
head.

Focused task browser coverage includes create/edit/complete/reopen, exact review binding, real lost
acknowledgements with identical retry bodies and replay receipts, pending navigation/Back, revision
conflict, full-source revocation, retained unsaved drafts, membership/session loss, stale detail
responses, late acknowledgements after sign-out, explicit missing IDs and malformed response
ownership. Cross-owner/firm server policy is separately exercised by real PostgreSQL/HTTP tests. The
leave-warning regression checks cancelable-event prevention while an actual session response is
gated; it does not inspect a native confirmation dialog.

All runtime cases use owned synthetic fixtures and disposable loopback PostgreSQL clusters. No
developer database migration, external processor, tenant account or production data is used. CI runs
the new cases through the existing full browser command; this change adds no parallel
database/controller profile, dependency or new service.

This host exhausted its shared `/tmp` during one browser context teardown (`ENOSPC`); the retained
trace completed the task assertions before that teardown failure. Final acceptance uses private
browser staging on workspace disk through the runner's existing `TMPDIR` support. PostgreSQL still
uses its freshly created, verified loopback cluster; no isolation guard was changed:

```sh
mkdir -p .artifacts/browser-runtime
TMPDIR="$PWD/.artifacts/browser-runtime" LEGAL_BROWSER_TASK_CAPTURE=1 pnpm test:browser
```

Local toolchain: Node 24.22.1, pnpm 10.20.0, Python 3.13.5 and PostgreSQL 17.11 on Debian 13.7.

## Research and independent review

The [updated research](research/legal-os-continuation-2026-10-29.md) separates official product
claims, Stanford's dated firsthand Legora exercises and our own reproducible implementation.
Independent backend, contract/domain, frontend, browser-proof and documentation reviews informed
this slice. Reviews corrected identifier serialization, SQL NULL checks, retained creation-draft
lineage, navigation guard release, immutable detail binding, leave-warning lifetime and hidden
mutation settlement. React review keeps the established Vite/React architecture; no framework or
library replacement was warranted.

The [next platform slice](plans/review-tables.md) is bounded multi-document review tables with
reusable versioned criteria and inspectable cell evidence. Governed Library reuse follows a working
consumer. General workflow composition follows at least two useful authorized actions with explicit
effect/recovery contracts.

## Boundaries carried forward

Broader DOCX acceptance remains blocked: retained evidence has 12 prepared candidates, 17 early
source refusals and 36 failed-closed outcomes across 65 selections. Those failure causes remain
unclassified. Native macOS Word acceptance has not run. There is no new approval or artifact export.

The independent self-host branch ends at schema 8; this product slice advances 11 to 12. Supported
assembly must reconcile all migrations/privileges, worker composition and every parser consumer,
including API proposal inspection and candidate comparison. Packaging, real-tenant identity,
restore/upgrade and a supported installation remain open. See the [active plan](plans/README.md),
[task contract](decisions/0045-personal-matter-tasks.md), [user guide](tasks.md) and
[self-host plan](plans/self-host-alpha.md).
