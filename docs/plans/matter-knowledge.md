# Matter knowledge and evidence-backed notes

Status: **search and human evidence-backed notes implemented; final topic-head release evidence
belongs to their PRs**. Baseline `318f2b8d4e1efc2c9183505c085ec6b1feb7942c` is the Ace workspace
head in draft PR #54. Its eleven hosted checks passed, including 425 browser scenarios; this is
evidence for that source, not for the proposed capability. Main's latest Checks and container
workflows were also green at `6b9b4d78416e4b48b0e38be8a2d3d2360d4b6437` when planning began. PRs
#50–54 remain an unmerged dependency stack. Reconcile that stack in order before treating the
continuation as a main-based release; this plan does not authorize merging or deploying it.

The [current research](../research/matter-knowledge-2026-11-03.md) and three independent audits
recommend a connected matter knowledge workflow. Existing [ADRs](../decisions/README.md),
[domain rules](../architecture/domain-and-authorization.md), [DESIGN.md](../../DESIGN.md) and
[ADR 0061](../decisions/0061-matter-assistant-and-saved-notes.md) remain authoritative.

## Complete milestone

A lawyer opens an existing matter, searches ready source content without knowing a filename, opens
an exact matching extraction passage with surrounding context, saves ordinary evidence, and
deliberately attaches selected evidence to an editable versioned note. After reload and API restart,
the note retains its original evidence/source identities and the reviewer can reopen each exact
passage. Changing note prose does not certify that the quotations support it.

The first implementation PR completes search → inspect → saved evidence. The second completes human
evidence-backed notes. The milestone is not complete until both paths have their evidence. The
searchable corpus initially contains only ready DOCX/TXT source extractions in the current matter.
Notes, model answers, review results, criteria, candidate text and other matters stay outside that
corpus because their inherited disclosure rules differ. No model or pilot firm is needed for this
manual workflow.

The search boundary is recorded in [ADR 0062](../decisions/0062-matter-source-content-search.md).
The independent PDF comparison is draft PR #56; it adds no product PDF support. Human
evidence-backed notes extend search PR #57 through
[ADR 0063](../decisions/0063-human-evidence-backed-notes.md): explicit saved-evidence selection,
independent canonical resolution, immutable provenance across attributed prose revisions and
additive v2 reads with unchanged v1 meanings. Selected quotations are bounded to 65,536 UTF-8 bytes,
sixteen evidence records and four complete inherited sources; excess is refused after current
authorization. Final verification and release results belong to the continuation PR.

The first slice passed local `pnpm check` (578 tests), isolated integration (405), and the complete
448-scenario built/Vite/forwarded browser matrix, with zero flaky or skipped cases. The final
unknown-save wording/count correction was additionally rechecked in all eleven built search
scenarios. Independent backend, UI, packaging and rendered reviews informed the final result; the
single visual correction received a scoped `ship` verdict. The four new wire schemas preserve all
177 existing schema bytes, and migrations 1–18 remain byte-identical. Hosted checks and the
clean-source native/container/Compose artifacts own the release evidence for the eventual PR head;
these local counts do not substitute for those artifact proofs.

## Decisions before implementation

1. Record a boundary ADR and named wire schemas for bounded queries, exact hit identity, coverage,
   result caps/pagination and explicit inspection. Query/index profile and deterministic ordering
   must agree before UI/backend work diverges. Do not assign a migration number before checking the
   then-current ledger.
2. Measure literal/phrase versus PostgreSQL lexical search on a small owned corpus. PostgreSQL is
   the first adapter candidate; an embedding provider, vector store and new service are not
   prerequisites. Scope syntax, normalization, hit budget and cost limits are implementation gates,
   not unspecified promises to search everything.
3. Specify deterministic passage planning with exact half-open UTF-8 ranges, content digests and a
   planner version. Preserve source text, whitespace, combining characters and repeated occurrences.
   Index terms, JavaScript UTF-16 offsets and database lexeme positions are not source anchors.
4. Decide how the rebuildable index is populated after extraction and backfilled for existing
   sources. Reuse the current worker/outbox composition through owned operations, with bounded,
   idempotent processing and fencing where leased work can publish. Indexing failure must not
   invalidate successful extraction, saved evidence or notes. Define ready, pending and failed index
   coverage before exposing counts.
5. Record a separate additive human-evidence note contract in the second PR. Current manual notes
   permit source bindings but no typed human citation attachment. Preserve existing v1 wire meanings
   and machine origins; do not fabricate an Assistant result. The new boundary must preserve exact
   evidence IDs/ranges, author attribution, full source union and immutable provenance separately
   from edited note prose. Freeze the selected evidence set and its complete inherited source union
   when creating a new note; prose revisions cannot remove or replace them. A different selection
   requires a new note unless a separate lineage-changing operation is specified. Do not attach
   evidence by mutating an existing source-free or Assistant-origin note. Keep the four-source note
   bound unless a separately reviewed decision changes it; reject excess selection explicitly.

## Architecture and authority

Keep the modular monolith and the existing API/worker separation. A small source-search owner owns
query semantics and a rebuildable projection keyed by document/extraction identities, original/text
digests and index profile. Documents/evidence remain authoritative for canonical bytes, extraction
warnings and saved spans. The existing note owner owns note versions, provenance, compare-and-swap
and command receipts. Do not add a generic knowledge kernel or duplicate Project/Vault registry.

The PostgreSQL adapter must restrict candidate material to the requesting principal's current
authorized source set before ranking, counting, pagination or disclosure. An index hit is never a
permission. No inaccessible filename, snippet, hit count, index-failure count or ranking influence
may leak through a global cache or corpus-wide statistic. Resolve candidate ranges against the
canonical extraction and reauthorize exact inspection, evidence creation and note commits. Hold
current authoritative source permissions through local commits, including evidence-derived
restrictions; never weaken the existing evidence owner's provenance checks.

Bound result and passage sizes, query complexity, index work and request duration. Queries can be
confidential: keep their text out of routine logs, analytics and shareable URL parameters. Exact
source links can remain addressable, while in-memory query/back state stays principal/matter scoped.
Expose partial coverage and caps. No hits means no hits in the disclosed searched scope, not proof
that an obligation or document is absent.

## UI completion

Use the existing Files workspace and reader, with an explicit **Search file content** mode distinct
from filename filtering. Do not add a global omnibox or another permanent navigation destination.
Preserve the Ace Lightbound/Langdock rail, frame, local fonts, native primitives and source face.

Show scope and accessible coverage, then filename, literal passage and a compact exact-version
identity for each result. Open passage reveals surrounding canonical text and the existing Save
evidence action. Extraction warnings remain inspectable. Any word highlighting must be an escaped
rendering of validated ranges, never injected database-generated HTML or a rewritten quotation.

Desktop reuses the list/reader relationship; narrow screens open the reader with Back to results,
restored selection/scroll and focus. Support Enter submission, visible focus, announced status and
44px phone targets. Model idle, searching, results, no matches, partial coverage, transport failure,
unavailable exact version and changed access distinctly. Invalid, unsupported or over-budget queries
need field validation rather than a no-match or transport-error result. Keep controls stable while
coverage requests complete, including pointer-down/up behavior.

The note continuation explicitly selects saved evidence and its complete source set. Display
human-selected quotations separately from note prose and original machine-origin citations. Keep
dirty drafts, conflicting revisions and unknown write reconciliation within the existing owner.
Revocation evicts results, exact source bodies and every derived note view, including hidden panes;
late responses must not restore data after matter/principal changes or sign-out. Within the same
matter, an older query, filter, page or selected-result response must not replace a newer intent.
Bind request generation and exact selection before committing any result to the view.

An optional handoff to existing Assistant must reopen explicit source selection and processor
preflight. It retains one–four complete sources and the 65,536-byte context limit. Searching a
matter does not consent to sending the matter, and retrieved snippets are not the current Assistant
API.

## PR sequence and parallel work

| Cut                         | Intent                                                                                                                              | Observable exit                                                                                                               |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Planning (this topic)       | Research, scope, dependency order and acceptance                                                                                    | Reviewable proposal; no runtime, UI, schema or dependency change                                                              |
| Search vertical slice       | Owned projection/query API, exact reader continuation and ordinary evidence save; coupled schemas, migration and packaged consumers | Search more than four ready sources; inspect the intended occurrence; save and reopen exact evidence after restart            |
| Human evidence-backed notes | Explicit human evidence contract, provenance persistence, existing note UI and exact passage continuation                           | Create/edit/reopen an attributed note; original evidence and full source union survive revisions, conflict/replay and restore |

After contract agreement, work in parallel on domain/application/PostgreSQL, Files/reader UI,
independent security/Unicode/browser fixtures, and a bounded PDF comparison protocol. Keep disjoint
file ownership until shared contracts are integrated. One integrator owns generated schemas,
migration registration, shared composition/styles, build artifacts and delivery records. Extract a
package only for a real second consumer or isolation boundary; do not introduce infrastructure to
make parallel work easier. Keep one intent per commit and draft PR; independently review the actual
diff and final rendered screens. Use isolated worktrees when implementation lanes need conflicting
shared files.

## Acceptance and release proof

- Owned fixtures cover a matter with more than four sources, duplicate filenames and repeated
  passages, decomposed accents, emoji, BOMs, whitespace, no matches and bounded/partial results.
  Compare retrieval against labelled exact passages rather than only checking that a result exists.
- Restricted-role PostgreSQL/HTTP tests cover cross-firm/matter IDs, mixed grants, revocation before
  ranking/inspection/save, stale index versions, changed extraction identity and evidence-derived
  restrictions. Missing/stale projection data must never select another occurrence or extraction.
- Exercise indexing interruption, duplicate delivery, bounded retry/rebuild, existing-source
  backfill and clear readiness. A corrupt/lost index can be rebuilt without altering originals,
  evidence or notes. Rebuilding never resurrects permissions.
- Verify the complete UI flow and dirty/uncertain states in controller-owned built-CSP, Vite and
  forwarded installations with zero retries. Include hidden-pane revocation, delayed responses,
  principal switches, obsolete same-matter query/filter/page/result responses, query validation,
  pointer races, keyboard/zoom and desktop/tablet/phone captures.
- Run `pnpm check` and isolated integration checks for each relevant implementation. Preserve the
  actual prior schema artifact and rehearse migration rollback, upgrade, restart and fresh encrypted
  restore through native/container/Compose consumers. Keep originals, note versions, evidence
  provenance and least-privilege roles intact; disclose index rebuild/coverage during recovery.
- Record corpus/workload, query latency, indexing lag and passage recall at a fixed hit budget.
  Choose thresholds before held-out evaluation. Synthetic checks establish engineering behavior, not
  qualified legal quality, real-provider acceptance or firm-operational signoff.

## Subsequent platform milestones

| Priority                                      | Next complete capability                                                      | Required gate                                                                                                                                                                |
| --------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parallel research, then implementation        | Born-digital PDF → inspected exact text → existing evidence/review reuse      | Compare pinned parsers, full distribution rights, reading order, page mapping and confinement on owned PDFs; scans/OCR and unsupported/encrypted inputs stay explicit        |
| After search contracts and measured retrieval | Retrieval-assisted matter answers → exact citations → saved work              | New frozen corpus/passage/retriever manifest and context contract, full processing consent/source lineage, evaluated recall and answer support; no silent change to ADR 0061 |
| Professional work product                     | Selected saved content → immutable professional artifact → reviewed delivery  | Artifact/version/approval contracts and actual format acceptance; existing DOCX candidate and native Word gates remain authoritative                                         |
| Connected firm workspace                      | Read-only Microsoft/DMS source sync, then collaboration and controlled writes | Approved environments, permission freshness, immutable source mapping, ethical walls, idempotency and separate send/save-back approval                                       |
| Governed automation and external research     | Versioned action workflows, then rights-cleared UK/Ireland research           | Real owned actions, durable approvals/recovery, extension isolation, source rights/currency and qualified jurisdiction-specific evaluation                                   |

These are dependency priorities, not calendar estimates or assertions of competitor parity. A pilot
firm is still required for actual IdP/TLS, independent administrator/key custody and operational
acceptance; it does not block the owned synthetic engineering work above.
