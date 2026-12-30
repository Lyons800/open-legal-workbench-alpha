# Governed Library reuse: research checkpoint

Checked **1 November 2026**. Continuation of
[Library discovery research](library-discovery-2026-11-01.md). This is product and engineering
research, not legal advice or competitor-internals evidence.

## Product direction

Legora describes organization-wide reusable templates in Tabular Review, with source inspection and
human review controls. Its Skills page describes inspectable instructions, administrator-controlled
sharing and continuing matter permissions. Those are useful product expectations for reusable firm
knowledge; a public description does not reveal its transaction model or establish equivalent
behavior here. Sources: [Tabular Review](https://legora.com/product/tabular-review),
[Skills](https://legora.com/product/skills).

Harvey's public Library release-note index describes centralized prompts/workflows/examples and
administrator management. Its 28 October 2026 entry adds document templates applied to generated
documents and presentations. This supports a Library that eventually holds several concrete useful
types. Our first published type is review criteria; document-template application needs separate
formatting, rights and native-document acceptance. Source:
[Library release notes](https://help.harvey.ai/release-notes/category/library).

Our inference: finish a small reusable-knowledge workflow before general agent composition or a
resource-type catalogue. A publisher authors source-free criteria, another authorized lawyer
inspects an exact version and adopts it into a matter, and later publication/withdrawal leaves saved
work stable. Preserve the user's confirmed list and version inspector, with separate Firm criteria
and Matter criteria collections.

## Commit-time authority and replay

PostgreSQL documents that row locks remain until transaction end and conflict with changes to the
same rows. Under Read Committed, locking reads wait for concurrent changes and re-evaluate the
updated row. Repeatable Read can fail when a row changed after the snapshot. These mechanics support
the existing explicit policy-lock boundary; they do not automatically authorize an action or make
unrelated application effects atomic. Sources:
[PostgreSQL 17 explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html),
[transaction isolation](https://www.postgresql.org/docs/17/transaction-iso.html).

RFC 9110 defines idempotency in terms of the intended server effect of repeated requests. It does
not make arbitrary POST operations safe to retry. Our mutation operations therefore use exact
principal-scoped identities, stored request hashes and original receipts, with fresh authority
before replay. A lost or malformed successful response is an unknown outcome until the exact
operation is reconciled. Source:
[HTTP semantics, section 9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#name-idempotent-methods).

The resulting publication/adoption policy is our design, recorded in
[ADR 0054](../decisions/0054-governed-firm-criteria-and-exact-adoption.md). Withdrawal stops fresh
adoption, including replay after withdrawal, while historical snapshots and origins survive. It does
not claim to recall copies or verify the publisher's rights statement.

## Verification boundaries

Use original synthetic authoring, explicit local publisher grants, actual constrained-role
transactions and complete browser workflows while no pilot firm is available. Real schema-transition
and encrypted recovery proofs are necessary for this persisted change; their
[release decision](../decisions/0056-schema14-packaged-upgrades.md) keeps old and new schema
evidence distinct. Synthetic mechanics do not establish confidential firm operation or legal
quality.

DOCX diagnostic work proceeds in a separate branch with the historical acceptance matrix intact.
Checkpoints may localize failures without widening preservation or export gates.
