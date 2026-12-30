# Selected-cell assistance: concurrency and accessible intent

Checked 2 November 2026. This research supports the bounded continuation of the existing assistance
workflow; it is not a fresh competitor capacity or legal-quality claim.

- [PostgreSQL 17 explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html)
  describes transaction-held row locks and consistent lock acquisition to reduce deadlocks. This
  supports holding source/table authority through local admission and sorting child cancellation
  locks. It does not establish exactly-once external processing.
- [PostgreSQL 17 transaction isolation](https://www.postgresql.org/docs/17/transaction-iso.html)
  explains that successive statements under Read Committed can see different committed state.
  Therefore a transaction alone does not freeze selection: explicitly lock and recheck it. Read
  progress and cancellation metadata in one SQL snapshot to avoid an internally inconsistent view.
- [W3C checkbox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/) describes accessible
  names, checked state and Space-key operation. Use native labelled checkboxes for explicit per-cell
  choices alongside existing cell-inspection controls. Preserve existing grid keyboard behavior
  rather than adding a new custom selection widget.

Our decisions are an eight-cell initial cap, all-or-nothing local admission, immutable ordered
selection, existing independent child execution and individual human saves. These are engineering
and consent choices tested in the repository, not limits derived from the cited sources. Existing
profile accounting remains shared; admission promises no provider capacity or legal accuracy.

The earlier [table-assistance plan](../plans/table-assistance.md#primary-source-research-and-limits)
retains the product research from Legora, Harvey and citation evaluation. No new competitor claim is
inferred from this change. Model usefulness, citation proposition support, native Word behavior and
firm operation require their separate acceptance evidence.
