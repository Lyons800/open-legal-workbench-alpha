# Bounded review tables and reusable criteria

Status: **implemented; local acceptance passed**, 31 October 2026, on `feat/manual-review-tables`,
based on draft #36 at `4ded49068225cd2ead0d440fc75a9acb59ba5608`. This follows personal Tasks/My
work within Reviews. See [ADR 0046](../decisions/0046-manual-review-tables.md), the
[user guide](../review-tables.md) and
[dated implementation research](../research/manual-review-tables-2026-10-31.md).
[Delivery evidence](../manual-review-tables-delivery.md) records the complete local check,
integration and browser results; remote checks remain specific to the pushed PR head. It adds no
provider integration or export capability. The [platform plan](legal-os-platform.md) and
[dated research](../research/legal-os-continuation-2026-10-29.md) support persistent tables,
inspectable cell evidence and reusable questions. Vendor demonstrations are not acceptance evidence.

## First complete outcome

A lawyer selects readable documents in one matter, saves a versioned set of review questions,
creates a table, answers cells manually with exact evidence, records review decisions and locks
finished cells. They reopen the same table after restart and reuse the exact criteria version in a
second table. Every step works without a model account. Start within the matter's existing Reviews
surface; introduce a separate destination only with this complete workflow and tested exact links.

Implemented bounds are 1–8 document rows, 1–10 criteria and at most 80 cells per table, aligning
with existing review/assessment limits rather than widening them incidentally. Preserve the current
5 MiB intake limit. The ADR and closed schemas bound question, answer, note and history sizes and
reject excess explicitly. No spreadsheet formulas, arbitrary columns, cross-matter rows, assignment,
notifications, document approval or export are implied by this slice.

## Owned records and exact identities

- A **criteria set** has a stable matter-scoped identity and immutable numbered versions. Each
  version binds ordered criterion IDs, questions, answer types, declared choices, authored
  instructions, provenance, contributing source versions and a canonical digest. Saving an edited
  set appends a version; existing tables retain their selected version. Initial reuse stays within
  that matter. Firm-wide publication and Library governance require a later boundary.
- A **table** owns its title, creator, immutable input manifest and advancing revision. Its frozen
  rows bind document/version/hash and extraction/version/text hash; its criteria reference binds the
  exact saved version/digest. Changing inputs or criteria creates a new table in v1. Do not rewrite
  historical cells or silently follow the latest criteria version.
- A **cell** has a stable table/row/criterion identity and immutable answer versions. Bind each
  version to the exact row input and criterion version, author, time, structured value, evidence
  links and rationale. A cell uses its own row as answer context; cross-row synthesis is later work.
  Preserve the criteria's inherited dependencies even where they are not quoted as answer evidence.
- A **cell decision** references the exact answer version. Lock/unlock and decision events are
  attributed and append-only. They are human review records, never whole-document approval.

Start with bounded text, boolean, real date-only and declared-choice values. Represent unanswered,
an authored answer and “not found in the inspected source” distinctly; an empty string is not a
negative answer. A not-found observation records inspection scope and rationale, not invented quote
evidence or proof of legal absence. Positive source-backed assertions attach existing exact
`SourceSpan` identities from the cell's row; independently resolve their immutable versions and
half-open UTF-8 offsets. An unsupported interpretation remains explicitly identified as such.

## Conservative v1 disclosure and authority

Authorize the **entire table** against the union of all row and criteria-version dependencies; the
reader must satisfy every contributing restriction. This deliberately hides all rows, cells, titles,
counts, filters and review history when any required source becomes unavailable. V1 does not claim
safe partial-table redaction or independently disclose a cell through another route.

Criteria versions inherit their own complete source restrictions; reuse cannot broaden them.
Authored criteria without source examples still require matter authority. Do not infer that copied
examples are unrestricted because they became instructions. Store authoritative lineage separately
from client assertions, and freeze it when a criteria version is saved.

Current active-firm/principal/matter and exact document-grant checks apply. As defined in ADR 0046,
any currently authorized matter member may edit tables and criteria while retaining full source
authority; successful OIDC, ownership or a task link grants no source access. No supervisor or
assignment role is invented. Reauthorize reads, mutations, lock/unlock, version reuse and idempotent
replay. Acquire policy/source locks before table/cell locks in deterministic order; commit CAS
changes, immutable history, operation receipt and outbox atomically. A replay returns current
authorized state with its original receipt. Independent cell CAS revisions let edits to different
cells proceed without false conflicts; the immutable table configuration identity must still match.
Do not use a stale whole-table client snapshot to replace other cells.

## Human correction, locks and later execution

Manual editing appends an answer version; its new content starts without the prior version's human
decision. A locked cell refuses replacement until an explicit authorized unlock. Unlocking retains
history and does not itself change the answer. A later automated regeneration must target exact
cell/input/criterion identities and an expected cell revision; it cannot overwrite a locked or
subsequently edited cell, or inherit an earlier decision. Failed/stale work leaves the saved answer
intact and visibly reports its outcome.

Do not dispatch batch work in v1. If later justified, compose the existing processing-permission,
assessment validation and fenced execution boundaries through owned operations. Separate table/cell
human state from run, attempt, cancellation and provider uncertainty. Persist explicit frozen batch
inputs and per-cell receipts; partial success is not table completion. No provider SDK, scheduler,
generic workflow engine or execution state belongs in the table domain.

## Implemented repository boundaries and subsequent work

1. ADR 0046 defines table/criteria ownership, full-table disclosure, typed answers, lineage,
   capacities, revision granularity and retry semantics. Keep Tasks, reviews, assessments and cells
   distinct; do not extend `ReviewCase` metadata into a universal artifact registry.
2. The manual vertical slice contains pure `apps/server/src/modules/review-tables` decisions,
   authorized `application` operations/ports, PostgreSQL adapter/migration and precise role grants,
   HTTP reads/mutations, closed contracts and generated schemas, plus a real browser
   table/inspector. Coupled consumers stay together in one PR, with migration 13 at the actual
   integration base.
3. Versioned criteria save/reuse works through that table consumer, with immutable history and exact
   deep links. Criteria remain inside the same server module until another functioning consumer
   justifies extraction. No empty Library package or sidebar item.
4. Consider optional automated population only after the manual/reuse contract and acceptance pass.
   Approval/export, team collaboration and cross-matter publication need separately specified work.

Reuse `modules/evidence` resolution and existing document/extraction wire identities. Review and
assessment repositories provide authorization/transaction patterns, not tables for the new module to
mutate. Expose narrow shared authority helpers where needed; do not import another domain's
internals. Browser values use the CSP-safe contracts entry. Add no runtime dependency or new
service.

## Acceptance contract

- Create two tables from different selected rows using one exact criteria version; answer, inspect
  Unicode evidence, correct, decide, lock/unlock and reopen after API/database-process restart. A
  later criteria version leaves both existing tables and their evidence resolvable unchanged.
- Reject cross-firm/matter inputs, mismatched row evidence and forged criterion/source identities.
  Revoke an uncited row or criteria dependency: every table/cell/list/count/replay path fails
  closed.
- Race independent cell edits and stale same-cell edits; prove exact retries, changed-body
  conflicts, rollback of answer/history/receipt/outbox and refusal to replace locked or subsequently
  edited work.
- Verify keyboard grid/inspector access, responsive fallback, empty/partial/loading/error states,
  exact links/history and stale-response eviction through isolated built-CSP/Vite/forwarded browser
  tests. Keep model/legal quality, native Word and supported installation claims separate.
