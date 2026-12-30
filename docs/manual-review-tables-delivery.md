# Manual review tables and criteria delivery

Implementation date: 31 October 2026. This topic starts from draft #36 at
`4ded49068225cd2ead0d440fc75a9acb59ba5608`, on `feat/manual-review-tables`. It is a stacked product
checkpoint, not a merged release. Implementation commit `fcb667d82a65beb840b2320dddf3c252a750e654`
contains the coupled feature, contracts, migration and regressions. Delivery documentation is a
separate commit. Partial or failed runs are not acceptance evidence; remote checks are reported
against the pushed draft PR head separately.

## Delivered workflow

Within a matter's Reviews, lawyers save criteria with questions, instructions, authored provenance
and fixed contributing sources, append versions, then reuse an exact version in multiple tables.
Tables freeze selected document/extraction identities and hashes. Their cells retain typed answers,
own-row saved evidence, inspection rationale, exact-answer human decisions, locks and attributed
history. Explicit clearing creates a new unanswered version without recovering an older answer. The
[user guide](review-tables.md) describes the complete manual workflow and current bounds.

The implementation follows [ADR 0046](decisions/0046-manual-review-tables.md): a pure domain,
authorized application operations and ports, a PostgreSQL adapter, migration 13 with precise role
grants, HTTP operations and 19 additive closed wire schemas. The generated inventory is 120 schemas.
No runtime dependency, service, provider account or implicit database migration is introduced. The
existing Tasks, review cases and document workflows retain their separate meanings.

All currently authorized matter members can edit when they retain access to the entire source union.
Every row and criteria dependency is authorized before disclosure, mutation or replay. Lists apply
the visible 100-record limit after authorization and disclose no hidden total. Positive answers
independently resolve existing exact own-row evidence; not-found and unsupported interpretation
remain explicit distinct observations. Cell CAS revisions avoid false conflicts between different
cells. State, immutable event, receipt and outbox commit together; SQL constraints also reject
orphaned/extra context, incomplete matrices and events without their committed projection.

The browser validates response identities, immutable versions, complete cell matrices and mutation
receipt coordinates. A stale acknowledgement cannot publish retained private data or navigate.
Uncertain writes retain exact commands in tab memory, block competing writes/navigation, and recover
through the original operation receipt with current authorized state. Transport settlement releases
busy state while Activity is hidden; access must be rechecked before retry. Source-derived unsaved
criteria/table drafts retain their original dependencies until they are discarded or reauthorized.

## Verification

The complete `pnpm check` passed: formatting, builds, ESLint, browser types, dependency boundaries,
all 120 generated contracts and **377 tests** (222 Node unit, 86 scripts, 47 web model/routing and
22 Python). `pnpm test:integration` passed **210 tests**, with no failures or skips, including the
final deferred event/projection guard. The complete `pnpm test:browser` passed **234 tests**: 175
manual/platform, 15 assessments and 44 candidates, with zero failures, skips, flaky results or
retries. This includes **37 new table cases**: 18 each on built CSP and Vite, plus one forwarded
localhost case. The earlier 36-case focus run also passed after the final draft-retention,
dirty-decision and transient-disclosure fixes; it is not substituted for the complete run.

The final sequential controller recorded exit 0 for `pnpm check` at 20:43:36 UTC and
`pnpm test:browser` at 21:01:42 UTC on 31 October. Its staged implementation diff SHA-256 was
`0c94928e8a8334224cb82e655888c1eaffcac01577fbe280ad00e68f129c2e5f`, unchanged at the implementation
commit. Owned local records are `.artifacts/review-tables-verified-status.json`,
`.artifacts/review-tables-check-verified.log`, `.artifacts/review-tables-integration.log` and
`.artifacts/review-tables-browser-verified.log`, plus all three
`test-results/browser-*-summary.json` records. Final documentation changes receive a separate
formatting and diff check. Remote CI results belong to the exact pushed head and do not follow from
local acceptance.

All integration/browser records use owned synthetic sources and disposable loopback PostgreSQL
clusters. Browser staging uses `.artifacts/browser-runtime` through existing `TMPDIR` support
because this host's shared `/tmp` is almost full. PostgreSQL's owned `/tmp` cluster guard remains
unchanged. The manual cohort grew from 138 to 175 cases: its Playwright/controller deadlines are
12/13 minutes, while assessment/candidate cohorts remain at 8/10 minutes. The complete CI browser
job now allows 30 minutes. Per-case timeouts remain 45 seconds, expectations 10 seconds and retries
zero. No development database was migrated, no existing data reseeded and no external processor
invoked.

## Research and review

[Dated primary-source research](research/manual-review-tables-2026-10-31.md) distinguishes Harvey's
documented row API, Stanford's narrow fictional Legora exercises and our own reproducible evidence.
It motivates a persistent grid/source inspector, separate save/review/lock controls and explicit
empty-state authoring. No tenant comparison, model benchmark or legal-quality claim is inferred.

Parallel domain/contracts, backend and frontend owners cross-reviewed the actual implementation.
Material fixes included canonical JSON hashing/comparison across PostgreSQL JSONB, valid escaped
Unicode HTTP limits, complete source lineage on mode changes, source identity validation and
deferred event/projection completeness. A separate browser review requested same-cell conflict
recovery and lost criteria-save/revocation cases; both are included in the regression suite.

The independent final staged-diff reviewer identified and re-reviewed fixes for lost cell drafts on
ordinary focus return and decisions against an older saved answer while a correction remained
visible. Same-cell/same-revision drafts now survive authorized revalidation; a newer revision or
lost authority discards them. Dirty answer fields block both decisions and locking until
save/discard. The reviewed implementation returned no unresolved findings. A further gated
mode-switch regression checks transient added nodes and input values: the exact completed read scope
must match before retained private fields enter the DOM. Its prior-mode access check settles before
revocation, so a legitimate earlier eviction cannot be mistaken for a missing error screen. All 36
focused table checks pass across built CSP and Vite, including these corrections.

The fresh visual reviewer returned **ship** within nine captured desktop/tablet/phone viewports. A
separate documenter preserved the exact scope and scanner findings in the
[finish record](../apps/web/.impeccable/review-tables-finish.md). Captured PNG bytes and SHA-256
sums are retained under `.artifacts/review-tables-design/`. The authenticated stock browser
inspector was not run; the owned browser supplied runtime and CSP evidence. Lower decision/history
and criteria fields remain outside pixel acceptance. The incumbent design files are preserved; this
is an ordinary extension of the existing workspace.

## Remaining platform gates

Optional automated population needs an explicit frozen cell/input/criteria manifest, current
processing permission, independent validation and fenced recovery through the existing worker
boundary. It must respect locks and stale revisions and create fresh unreviewed answer versions.
Firm-wide criteria publication needs deliberate source-rights and publication/revocation policy;
this matter-local library does not silently broaden restrictions.

Broader document acceptance remains blocked: the retained 65-case matrix has 12 prepared candidates,
17 source guards and 36 failed-closed, unclassified mutation/reopen failures across 52 originals.
Native macOS Word observations have not run. This feature adds no artifact approval or export.

The separate self-host draft stack ends at schema 8; this product topic advances 12 to 13. Supported
assembly must reconcile migrations, grants, worker compositions and every parser consumer before
install, restore/upgrade or real firm identity acceptance. Authentication of a cloud CLI is not
deployment authorization. See the [active plan](plans/README.md),
[self-host plan](plans/self-host-alpha.md) and [document gates](plans/document-editing-gates.md).
