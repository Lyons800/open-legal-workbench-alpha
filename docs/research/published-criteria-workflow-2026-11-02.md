# Published criteria to a manual review table

Research checked **2 November 2026**. This is a design and implementation recommendation for L3 in
the [criteria Library plan](../plans/criteria-library.md). The inspected starting point is
`82dee286`, including [ADR 0046](../decisions/0046-manual-review-tables.md) and
[ADR 0054](../decisions/0054-governed-firm-criteria-and-exact-adoption.md). Implementation, rendered
browser verification and legal usefulness require their own evidence; this document does not claim
those checks have passed.

## Product evidence and its limits

| Primary source                                                                                    | What the vendor publicly describes                                                                                                                                                                                                                                                                   | Implication for this milestone                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Legora Tabular Review](https://legora.com/product/tabular-review)                                | Documents form rows, prompts form columns, and reusable templates carry team knowledge. Cells expose reasoning and source documents; review controls include cell locks. Its published table illustration places document and column actions above the grid, with a focused column editor beside it. | Preserve the familiar document/question structure and a direct path into the existing table inspector. The illustration is marketing material, not an authenticated usability test or evidence of internal authorization.            |
| [Legora Workflows](https://legora.com/product/workflows)                                          | Workflows connect native review, research, translation and drafting capabilities. A published builder illustration presents named capabilities as selectable steps.                                                                                                                                  | Compose an existing owned capability first. Its broader builder is a future product reference; L3 has one local action and does not need an empty tool catalogue.                                                                    |
| [Harvey Review Tables release notes](https://help.harvey.ai/release-notes/category/review-tables) | September 2026 updates describe guided creation, a table homepage and a less cluttered table interface. Other listed updates include cell locks, inline correction, column reference files and table steps in custom workflows.                                                                      | Make setup and the saved artifact easy to understand. These are vendor release claims, not proof of their transaction, source-rights or replay implementation. Assistant-led creation is not a capability of our deterministic flow. |
| [Harvey Getting Started](https://help.harvey.ai/articles/getting-started-with-harvey)             | The October 29 overview presents Library review-table resources as a starting point for a new table and warns that Harvey II experiences may differ across accounts.                                                                                                                                 | Start from the exact firm criteria already being inspected. Do not assume one fixed current Harvey screen layout.                                                                                                                    |
| [Harvey January 2026 product update](https://www.harvey.ai/blog/the-brief-january-2026)           | The update describes preserving verified or manually edited cells when rerunning table columns.                                                                                                                                                                                                      | Existing human work must survive any eventual automation. L3 creates unanswered cells and does not rerun or overwrite an existing table.                                                                                             |

The official Legora illustrations were inspected directly from the product pages:
[table and column editor](https://framerusercontent.com/images/cquTP5ZBHhjQEau1l5TeWpunAo.webp?height=1200&width=2000)
and
[workflow capability picker](https://framerusercontent.com/images/nevzRKAxQ4WBQM1uoFjcJ6DC5HQ.webp?height=1117&width=1860).
They are references, not assets to redistribute. Some individual Harvey help articles redirected to
authentication; the accessible official category summaries and product update above support the
bounded claims here. No provider login or firm environment was used. Vendor scale, accuracy,
jurisdictional coverage and generated answers are not acceptance claims for this repository.

## Smallest complete outcome

A lawyer inspects a published firm criteria version, chooses an authorized destination matter,
selects 1–8 readable exact document versions, supplies a table title and creates one manual review
table. The same local transaction creates the matter-local criteria copy, immutable adoption origin,
table, empty cells, operation receipts and outbox records. The saved table opens in the existing
matter review workspace. No model account, hosted control plane or pilot firm is needed.

This is our engineering inference, not a description of vendor internals. Keep the behavior inside
the existing review-table owner and existing schema-14 records. Do not compose two independent
browser mutations, manufacture a second criteria implementation or add a persisted workflow/run
registry for a bounded local transaction. Standalone adoption remains a useful existing action and
must continue to work independently.

Existing table creation already accepts immutable document-version IDs and resolves their initial
extraction identity in `review-table-records.ts`; this is not evidence of a mutable latest-document
bug. The new command should nevertheless bind each selected four-tuple explicitly:
`documentVersionId`, `documentContentSha256`, `extractionVersionId` and `extractionTextSha256`.
Compare these expectations with authoritative immutable metadata under the transaction. A newer
publication or another extraction must never silently replace the reviewed inputs.

Bind the exact firm item/version/digest, destination matter, normalized table title, new local
criteria identity, table identity and distinct operation identities. Reuse the owner's existing
criteria/table receipt meanings: criteria creation revision 1 and table creation revision 0 are
different coordinates. An acknowledgement must validate both effects, the immutable origin and the
table's exact local criteria/input identities before clearing the retained browser command. Do not
accept a free-text provenance note or a client-supplied actor as a substitute for origin or
authenticated attribution. Preserve the existing v1 command meanings through a named additive
contract and compatibility decision.

## Transactions, authority and recovery

[PostgreSQL 17 transactions](https://www.postgresql.org/docs/17/tutorial-transactions.html) describe
atomic visibility and rollback for a group of local changes. Therefore commit the local copy,
origin, table, cells and both receipts together: a failure between creation stages must leave none
of them committed. Reuse transactional helpers; nesting two independently committing application
methods does not provide that guarantee.

[PostgreSQL 17 isolation guidance](https://www.postgresql.org/docs/17/transaction-iso.html) explains
that separate Read Committed statements can observe different committed snapshots. Starting a
transaction alone is insufficient to serialize policy revocation or publication withdrawal against
this action. Use the current owner policy/source/item locking conventions, with one consistent order
across related commands. PostgreSQL's
[explicit-locking guidance](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-DEADLOCKS)
specifically recommends consistent acquisition order to reduce deadlocks. Source locks, publication
eligibility, resource identities and operation locks need explicit composition and race tests.

The
[Amazon Builders' Library idempotent-API article](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)
describes caller-provided request identities, atomic recording of the token and its mutations, and
rejecting reuse with different intent. Applied here, retain one exact request for explicit recovery
after a lost reply. Include its full normalized intent in receipt identity; do not infer duplicate
intent from similar titles or allocate new IDs on retry. This establishes one committed local
effect, not exactly-once external execution. No application-level automatic mutation retry or
external side effect is needed.

Reauthorize the active firm/principal, matter, complete source union and current publication
eligibility before writes and replay. A publisher capability is unnecessary for this ordinary reader
action and must not become an indirect matter-access grant. A new publication must not change the
selected exact version; a withdrawn selected version refuses new adoption according to ADR 0054.
Existing copies and tables retain their historical meaning.

Explicitly test **commit → lost reply → withdrawal → retry**. Adoption replay after withdrawal is
deliberately refused by L2 policy. The interface must not infer that creation rolled back, generate
new identities or promise success from that refusal. Following an uncertain outcome and a known
retry conflict, offer **Check requested table** through its ordinary currently authorized exact
read. That opens actual saved work; it does not acknowledge the unresolved command or grant fresh
adoption. Source revocation can still make that table unavailable. A generic unavailable response
must not disclose whether a restricted publication, source or table exists.

An exact replay can return a table containing later human answers. Validate the original immutable
receipts and creation bindings, then display the current authorized table; do not require it still
to be empty or replace it with a synthetic initial snapshot.

## Proposed working experience

Keep the incumbent restrained Library and table surfaces, locally shipped fonts and existing firm
and matter navigation. Impeccable's Operate guidance informed this planning pass; the supplied brief
substituted for a separate interview in this research subagent. This is not a rendered visual
assessment or a detector result. No design-system replacement is proposed.

Place **Create review table** beside the existing exact-version adoption action. Reuse the
destination-matter picker, then reveal an in-place setup form for that matter rather than another
global navigation destination. Keep the selected firm version visible, including instructions and
question count. Select exact documents and enter a title. Before submission, summarize the matter,
version, rows × questions and **Manual review; answers start empty**. Give full hashes and immutable
identifiers a readable details area; they should support inspection without dominating the form.

Document selection uses native labelled checkboxes in a fieldset with a concise legend, following
[W3C form-grouping guidance](https://www.w3.org/WAI/tutorials/forms/grouping/). Use freshly
authorized filenames and version/extraction context to distinguish repeated names; retain the
immutable four-tuples for the command. A filter must not silently drop existing selections. Show
selected count, bounds and visible-page search scope; do not imply inaccessible totals or
full-dataset search. Keep keyboard order, visible focus and a single-column narrow-screen layout.

Use explicit states with one truthful meaning each:

| State                                  | User-facing behavior                                                                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No matter selected                     | Ask for a destination before loading or selecting documents.                                                                                                |
| Loading authorized sources             | Show local waiting feedback; no stale prior-matter options.                                                                                                 |
| No readable documents                  | Explain that a readable extracted source is required and link to the matter's real Files workflow.                                                          |
| Ready                                  | Show selected exact version, documents, title and empty-cell summary.                                                                                       |
| Saving                                 | Disable competing selections/submissions and use the existing mutation navigation guard. A percentage or background agent trace would be invented progress. |
| Outcome unknown                        | Retain the exact command for explicit recovery. Do not call this a failed creation or unlock a competing create action. Signing out remains possible.       |
| Known retry conflict after uncertainty | Keep the unresolved outcome honest and offer the authorized requested-table check described above.                                                          |
| Saved                                  | Confirm that the table was created and provide its exact saved-table link. Completion means setup completed; the legal review still awaits human work.      |
| Current access lost                    | Evict protected metadata, drafts and options. Late responses must not repopulate the old account, matter or selection.                                      |

Use concise adjacent validation and a discoverable error summary, consistent with
[W3C form-notification guidance](https://www.w3.org/WAI/tutorials/forms/notifications/). Announce
saving, selection counts and success without unnecessary focus changes using appropriate status
semantics, following
[WCAG status-message guidance](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html).
Focus the saved result heading when intentionally entering the saved view and restore focus when
closing setup. A late acknowledgement may confirm only its own retained command, never navigate a
different inspector. Isolate the ordinary workflow draft from publisher-only status refreshes; a
nonpublisher must not lose reader selections because a publisher capability observation changes.

## Bounded acceptance

- Create through a real ordinary reader account from an exact published version and readable
  documents; inspect the empty table, origin and exact saved versions, then answer and review a
  source-backed cell using the existing table workflow.
- Inject failure between adoption and table/cell creation. Prove atomic rollback of records,
  receipts and outbox effects under the constrained SQL role. Retry a committed request and prove
  one local copy and one table; changed intent under either operation identity must conflict.
- Publish another version, edit the local copy later and withdraw the source version. Preserve the
  original table and origin. Exercise withdrawal/source-revocation races and both lost-reply
  recovery cases, including a table edited before replay.
- Reject mismatched four-tuples, forged digests/origins, wrong firms/matters, UUID aliasing,
  duplicate selections, unsupported bounds and unknown contract fields before committing. Treat
  unauthorized IDs indistinguishably and never expose partial dependency counts or metadata.
- Verify keyboard document selection, mobile layout, loaded-page bounds, exact navigation, reload,
  focus refresh, sign-out, context changes and late list/detail/mutation replies through the owned
  built-CSP, Vite and forwarded browser controller. Ordinary readers and publishers need separate
  selection/recovery coverage.
- Keep schema-14 installation/upgrade/restore behavior and all existing direct adoption/table
  contracts intact. Quality, integration, browser and independent actual-diff review must bind the
  delivered head. A planning document or deterministic fixture cannot establish legal usefulness.

Optional model population, workflow composition, scheduling, external connectors, legal-source
licensing, artifact approval/export and native Word acceptance remain separate boundaries. L3
completes a repeatable setup action and hands control to the existing human review workspace.
