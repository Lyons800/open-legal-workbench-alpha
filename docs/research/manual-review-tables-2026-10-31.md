# Manual review tables: product evidence and implementation choices

Research checked **31 October 2026** against the primary sources below. Implementation starts from
Tasks draft #36 at `4ded49068225cd2ead0d440fc75a9acb59ba5608`; this note describes the new slice's
decisions, not legal-quality, tenant-performance or supported-installation acceptance.

## A table is a saved work product

Stanford's two controlled Legora runs on 13 October produced a persistent table from three fictional
documents. Its account describes typed columns, a document/source inspector and separate review,
flag, edit and lock controls. That is firsthand evidence from a small synthetic exercise, not our
own tenant trial or a general accuracy benchmark. We checked the written account; this session did
not exercise Legora or independently inspect its screenshot controls.
[Stanford: Comparing documents with Tabular Review](https://ailearninghub.law.stanford.edu/legora-at-sls/tabular-review/).

We use that working pattern for an original extension of the existing workspace: a saved grid of
document rows and question columns, with a selected cell's answer, exact extracted source and saved
evidence inspected together. Manual authoring is the first complete workflow. It needs no provider
key, new agent framework or external service.

## Human changes are authoritative events

Harvey's documented row API distinguishes short answers, explanatory context, citations and human
review metadata. It specifically preserves a user-edited empty field instead of falling back to a
previous AI value. This is a documented API contract, not proof of every tenant's UI or recovery
behavior.
[Harvey: Get Review Table Row Details](https://developers.harvey.ai/api-reference/vault/get-review-table-row-details).

Our corresponding decision is explicit clearing: it appends an unanswered answer version, retains
history and invalidates the old decision. It never restores an older answer. Saving, recording a
decision and locking remain separate commands. A correction creates a fresh unreviewed version;
unlocking keeps the old history. No control approves a whole document or asserts legal correctness.

## Bounded architecture

The [bounded plan](../plans/review-tables.md) supplies the implementation scope: up to eight rows,
ten criteria and eighty cells. Criteria sets keep an immutable matter and source-dependency context;
edited questions/instructions append a version, with a thirty-version limit. Introducing different
source dependencies requires a new set. A table freezes its exact criteria version and
original/extraction identities. Cell writes use independent revision checks and at most one hundred
saved events per cell, so unrelated cell edits need not cause revision conflicts.

Current authorized matter members can read and edit only when they can read every contributing row
and criteria source. The entire table fails closed on losing any dependency, including an uncited
row or a criteria example that is not itself a row. Counts and history follow the same rule. V1 does
not attempt partial-table redaction. Criteria dependencies may add up to eight sources beyond the
eight table rows; their union is locked in deterministic order before state or receipts.

Positive typed answers attach exact saved evidence from their own row. Not-found observations and
authored interpretations are explicit states with rationale; neither fabricates a quotation or
proves the legal absence of a term. Calendar dates are date-only values, not computed court
deadlines.

Unknown writes retain their exact operation in browser memory for authorized replay. The server
atomically records state, immutable history, receipt and outbox. Hidden-view revalidation must not
leave saves permanently busy or allow older replies to disclose content. These are engineering
requirements verified with owned fixtures, independently of native Word and legal evaluation.

## Work deliberately sequenced later

Automated population/regeneration follows the manual contract. It must bind exact cell revisions,
inputs and criteria, respect locks, preserve human changes on stale/failed work and require fresh
review. No run action is added before those operations exist. Firm-wide Library publication, team
assignment, external connectors, research-source rights and approved artifact delivery retain their
separate boundaries. The existing [self-host](../plans/self-host-alpha.md) and
[Word acceptance](../docx-word-acceptance-delivery.md) gates remain open.
