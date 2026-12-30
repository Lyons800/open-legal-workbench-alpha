# Cell inspection and human-save implementation research

Checked 2 November 2026. This is a targeted continuation of the
[assistance product research](../plans/table-assistance.md#primary-source-research-and-limits), not
a new model-quality or legal acceptance claim.

- [React: Synchronizing with Effects](https://react.dev/learn/synchronizing-with-effects) describes
  aborting or ignoring obsolete fetch results and keeping user-triggered mutations in event
  handlers. We apply cancellation plus explicit scope/read/command generations. Aborting a browser
  request does not establish that a server mutation did not commit; retain exact commands when the
  acknowledgement is uncertain.
- [PostgreSQL 17: Explicit Locking](https://www.postgresql.org/docs/17/explicit-locking.html)
  documents conflicting row locks, transaction lifetimes and consistent lock order. Our authority
  union and shared table-owner transaction are application decisions. Deterministic revocation
  races, concurrent replay and deferred lineage constraints test their actual implementation.
- [W3C: Target Size (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)
  explains the 24 CSS-pixel minimum and exceptions. The existing mobile design uses larger primary
  controls; keyboard, source reading and desktop/tablet/phone checks matter alongside sizing. A
  screenshot or passing overflow check alone does not establish WCAG conformance.

No hosted framework, extra SDK, vector store or editor dependency is necessary for this slice. Reuse
the existing modular monolith, table owner, separate worker, durable receipts and source reader.
Matching a citation location remains distinct from verifying that it supports an answer.
