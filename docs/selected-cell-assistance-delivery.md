# Selected-cell assistance delivery checkpoint

Status: implemented on `feat/selected-cell-assistance`, continuing the exact single-cell inspector
base `147abe28b328460f18d6143c8f03bd98cbdcd8f6` from draft PR #50. This branch does not merge that
draft. Source and artifact acceptance are separate; exact-head CI and post-commit artifact evidence
belong to the continuation PR. [ADR 0060](decisions/0060-selected-cell-assistance-batches.md) owns
the design.

## Working outcome

Explicitly select one to eight individual cells, inspect their frozen sources/questions/revisions
and a common processor declaration, then request one durable batch. A stale, locked, unavailable or
active selected cell refuses the complete new admission. Atomic creation freezes ordered child
bindings and commits existing child runs, receipts and outbox together.

History and independent child progress survive reload. Requester cancellation preserves completed
and failed work, exact command replay reconciles lost acknowledgements, and the existing inspector
opens the exact selected child. Dirty manual answers and review notes block switching through batch
actions. Separate command/read generations, current source authorization and owned pending guards
protect retained work. Each suggestion still needs an individual explicit human save.

Schema 17 adds immutable batch/item/operation records and deferred journal closure. Existing single-
cell execution, shared budgets, unknown outcomes, response journals and human-save provenance retain
their owners. All 153 existing wire schemas and migrations 1–16 remain unchanged; six new closed
contracts bring the schema count to 159. No dependency, provider call, new worker or hosted platform
is introduced.

## Verification boundary

Fresh PostgreSQL/HTTP integration passed 363 tests, including concurrent first admission, second-
row processing denial, complete mid-admission rollback, uncited-source revocation, requester-only
cancellation and publication racing cancellation. Focused recovery passed eight tests with distinct
original 12→13, 13→14, 14→15, 15→16 and 16→17 transitions and fresh restores.

`pnpm check` passed 279 server/contract, 160 tooling, 82 web-model and 28 parser tests with the
final browser-fixture partitioning in place. All 388 browser regressions passed across fresh manual
(269), assistance (75) and candidate (44) installations. The final test-only cancellation hardening
was additionally rechecked in both isolated batch projects (20 tests), observing actual dispatch
order rather than assuming scheduler tie ordering. The fresh-process CSP validator now receives
owned fixture JSON through stdin, preserving disabled dynamic code generation without an OS
argument-size limit. All nine confirmation/action/progress captures at 1440/820/390 were reviewed;
the single final detector reported zero primary findings and 27 typography advisories. Post-commit
exact-head CI and native/container/Compose evidence must use the exact committed source;
source-level recovery alone does not establish shipped artifact operation.

The original schema-16 baseline is pinned to `147abe28b328460f18d6143c8f03bd98cbdcd8f6`, including
historical runtime/role closure and pre-upgrade human-save provenance. Batch artifact fixtures use
the complete configured catalog and a bounded separate test transaction to retain old queued fixture
rows while the real scheduler exercises batch children through SKIP LOCKED. No production selector,
state rewrite or budget increase is used; old state is checked after releasing the lock.

## Remaining acceptance

Batch admission promises no inference reservation or successful result. Existing shared dispatch
capacity can produce an explicit budget failure; unknown submission retains accounting and never
authorizes automatic resend. Finishing a batch is distinct from every child succeeding.

Native Word, broader DOCX acceptance, artifact approval/export, approved real-processor usefulness,
qualified UK/Ireland evaluation and independent firm identity/TLS/custody remain separate gates. The
shipped manual installation remains useful without model credentials.
