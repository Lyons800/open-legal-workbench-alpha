# Manual review tables

Open a matter's **Reviews**, then choose **Criteria library** or **Review tables** beside **Review
cases**. These are working modes inside the matter, with the same source restrictions as the saved
work. No model account is required.

## Save and reuse questions

In **Criteria library**, choose **New criteria set**. Name the set, record who authored the
questions and where they came from in **Provenance**, and add any instructions. Add 1–10 questions
with text, yes/no, date or declared-choice answers. A choice question needs 2–20 distinct choices.
You may attach up to eight contributing sources. Save the set before creating a table.

**New version** appends an immutable version. Source dependencies stay fixed across all versions;
create another set when those dependencies change. A set holds up to 30 versions. Existing tables
keep their selected version, questions and digest when a later version is saved. Local sets are
reused within their current matter. The [governed Library](library.md) provides separate firm
publication and exact-version adoption.

In **Review tables**, choose **New table**, give it a name, select the saved set and exact version,
then choose 1–8 document rows. **Create table** freezes the input document/extraction versions and
hashes. A table contains at most 80 cells. Create a new table to change its sources or criteria.

## Inspect, answer and review

Select a cell to open its inspector beside the exact extracted row source. On desktop, arrow keys
move between cells; Enter opens the inspector. On a phone, cells appear under their document name
and **Back to table** returns from inspection.

- **Source-backed answer** stores a typed answer with 1–8 saved passages from that exact row. Save
  passages in **Files** first, then refresh the table. **Show in source** highlights the exact
  quotation. Text, false, date and declared-choice answers retain their distinct types.
- **Not found in this source** records the scope you inspected and your rationale. It does not prove
  legal absence. **Unsupported interpretation** records a rationale without asserting source
  support.
- **Save answer** appends a version and removes any prior human decision. **Record decision** binds
  your acceptance, rejection or needs-review observation to the current answer version. Save or
  discard visible answer edits before recording a decision or locking the saved answer.
- **Lock cell** prevents answer changes, clearing and decisions until an explicit **Unlock cell**.
  **Clear answer** saves a new unanswered version; it never reveals an older answer beneath it.
- **Cell history** retains attributed answer, clear, decision and lock events, up to 100 per cell.
  At capacity the cell remains readable and exact retries remain available.

These decisions concern a cell answer. They do not approve a document or apply an edit. Extracted
text does not represent Word layout. **Version binding** exposes the exact input and criteria
identities for inspection.

The optional [Assistance workflow](table-assistance.md) now lives inside the same cell inspector.
Inspect a processor, request a source-bound suggestion, follow progress and review its citations.
**Review suggestion for saving** opens an editable typed draft with your own rationale; **Save
reviewed answer** records an ordinary human answer and exact machine-result attribution. It does not
record a human decision. Saved evidence remains restricted by the complete originating table, and
later edits or clearing preserve provenance. Disabled installations retain manual review.

## Links, access and uncertain saves

An exact table link is `/?matter=<matter UUID>&view=reviews&table=<table UUID>`. It loads the
current authorized cells for that frozen configuration. A missing target stays unavailable; another
table is not substituted. Existing review-case links keep their meaning.

Every row and every contributing criteria source must remain readable. Losing an uncited row or a
criteria dependency hides the whole table, including its title and history. Focus, visibility and
workspace re-entry recheck access before retained content or drafts are redisclosed. Access checks
are observations, not instantaneous revocation notifications.

If a save response is lost or becomes stale during an access check, **Retry same operation**
confirms the exact request. Competing writes and workspace navigation stay blocked until it is
resolved. The server returns the original operation receipt alongside current authorized state. The
frozen request lives only in this tab's memory; after a reload inspect saved work before repeating
an uncertain action. Unsaved criteria/table/answer fields are not durable drafts.

While access is rechecked, a selected cell's unsaved answer and reviewer note stay in tab memory.
They return only for the same authorized cell revision. A newer saved revision, changed selection,
lost access or changed account discards that retained draft; it is never attached to another answer.

Tables support manual work and optional single-cell suggestions. Bulk population, export, document
approval, assignment and notifications remain subsequent work. See
[ADR 0046](decisions/0046-manual-review-tables.md) and the
[platform plan](plans/legal-os-platform.md) for the boundaries that follow.

## Start from published firm criteria

The Library's exact firm-version inspector offers **Create review table**. Choose a matter, a title
and 1–8 readable document versions. Inspect the selected questions and immutable document/extraction
identities, then create the table. Adoption and table creation commit together: the local v1 copy,
immutable firm origin and initially unanswered cells are saved with exact receipts. The existing
table workspace opens for manual work.

This flow uses the published version you inspected, including when a newer eligible version exists.
Subsequent publications or local criteria edits do not rewrite the table. Withdrawal blocks fresh
adoption and replay according to the Library policy; existing authorized tables remain readable. The
[Library guide](library.md#create-a-review-table-from-a-publication) explains document limits, safe
retry and checking a potentially committed table after a lost response. Ordinary criteria and table
creation remain available independently.
