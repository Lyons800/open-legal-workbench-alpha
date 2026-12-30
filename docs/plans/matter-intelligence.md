# Matter intelligence and the connected working experience

Date: 3 November 2026. Status: **proposed next milestone; no retrieval, PDF or deployment capability
is added by this plan**. Implementation baseline is human evidence notes at
`407b172a0e5255c3a69d43d70d7966bcc2c98e53` in draft PR #58. Drafts #50–58 remain unmerged; reconcile
dependencies and current checks before describing a main-based release. This plan does not authorize
merging, external model requests or deployment to an unspecified host.

## Research and recommendation

Public primary sources checked on 3 November 2026:

| Reference                                                          | Published behavior                                                                                             | Implication for this workspace                                                             |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| [Legora Agent](https://legora.com/product/agent)                   | Plans, executes and reviews work, with deliverables in the project and reusable instructions.                  | Connect execution to inspectable saved work; a chat answer alone is an incomplete journey. |
| [Legora Tabular Review](https://legora.com/product/tabular-review) | Presents document review as a dedicated product surface.                                                       | Preserve a strong table workspace alongside the Assistant.                                 |
| [Harvey Vault](https://www.harvey.ai/platform/vault)               | Connects document collections, review tables, cross-document analysis and institutional knowledge.             | Reuse common source/version identity across views and make transitions easy.               |
| [doc.haus](https://doc.haus/)                                      | Shows source-linked questions, document comparison, review tables and editable work products.                  | Study the concrete question-to-source-to-work-product interaction.                         |
| [doc.haus repository](https://github.com/sure-scale/doc-haus)      | Describes a local workspace and explicitly distinguishes its local container setup from team/internet hosting. | Installation convenience and firm deployment acceptance are separate evidence.             |

These are vendor descriptions and public examples, not hands-on quality, speed or security findings.
No competitor code, assets or dependency has been adopted. The recommendations below are our
engineering judgment. Existing primary-source
[retrieval research](../research/matter-knowledge-2026-11-03.md) and the PDF comparison (PR #56)
remain inputs.

The largest near-term improvement is a connected matter workflow: ask a substantive question,
inspect the exact supporting passages, and deliberately preserve useful work. Retain the existing
Ace/Lightbound/Langdock visual direction in [DESIGN.md](../../DESIGN.md). Improve working layout,
interaction and defaults within that direction. Product breadth, visual similarity and benchmark
claims alone do not establish a frontier platform.

## Current behavior and the gap

- Matter content search and exact evidence capture work over ready DOCX/TXT extractions. Explicit
  human evidence attachments preserve complete inherited source restrictions in versioned notes.
- Existing Assistant questions are independent, with one through four explicitly selected complete
  extractions and a 65,536-byte context ceiling. Previous questions and notes are not model context.
- Automatic retrieval, conversational memory, product PDF intake, legal research and autonomous
  workflow execution remain separate capabilities. The manual release excludes model execution.
- Synthetic engineering tests do not establish live model or qualified legal usefulness. The public
  product descriptions above do not establish a comparative ranking.

The current synthetic desktop captures show an established calm shell and an existing source pane.
They also expose an opportunity to reduce default provenance density and preserve more room for the
question, answer and passage. Review captures at 1440px, 820px and 390px before implementing layout
changes; those screenshots do not establish performance or usability with lawyers.

## First complete capability

A lawyer opens a matter, explicitly chooses the ready-document scope, asks a question across a
bounded snapshot of that scope, inspects cited original/extraction passages without losing their
place, and deliberately saves an editable note with immutable answer/context provenance. Reload,
restart and source revocation preserve the existing correctness boundaries.

The first retrieval slice remains an independent question. Follow-up conversation, implicit history,
external legal research and autonomous actions require subsequent contracts. Search results are not
a complete reading of every document; the interface must disclose coverage, omissions and limits.

Required architecture decisions before implementation:

1. Add a separate ADR and additive wire contract. Preserve ADR 0061's complete-source behavior and
   existing note origins. Freeze corpus/scope identity separately from the exact passages actually
   supplied to the model, with retriever/planner, prompt, processor and policy versions.
2. Start by measuring the existing PostgreSQL lexical adapter and deterministic passage planner.
   Compare additional retrieval approaches only against an owned labelled corpus at the same context
   budget. No embedding service or agent framework is a prerequisite.
3. Filter unauthorized material before retrieval ranking and disclosures. Independently resolve
   every passage against canonical extraction bytes. Preserve authorization for all contributed
   inputs, including uncited ones, through processing, result disclosure and saved-note commits.
   Never use cached permission decisions as current authority.
4. Bound corpus size, passage count, query expansion, context bytes, duration and processing budget
   explicitly. Unsupported, stale, incomplete and insufficient-evidence cases retain named outcomes.
   A retrieval miss does not establish that a clause or obligation is absent from the matter.
5. Reuse the owned durable worker, receipts, fencing, cancellation and shared processing accounting.
   Keep model credentials outside the API. A deployable model-enabled profile requires its own
   explicit packaging and acceptance; changing an environment flag in the manual package is invalid.

## Working experience

Use the existing Assistant and source reader. On desktop, keep the active question or note beside
one contextual source inspector; preserve scroll, focus, draft text and selected passage on return.
On narrower screens, use a clear source/work transition with Back and retained state.

Lead with document names, readable citation labels, source excerpts, coverage and the next useful
action. Keep full hashes, byte coordinates and processing receipts in inspectable details. Original
document previews and exact extracted text must retain their distinct fidelity claims. Source
warnings and permission failures remain visible where they affect interpretation.

Show actual durable stages, partial coverage, cancellation and unknown outcomes. Avoid invented
percentages and automatic retries of possibly sent requests. Saving remains an explicit human
action; edited prose does not acquire newly validated support. Add keyboard shortcuts and a command
entry point only for real implemented actions, with discoverable alternatives.

## Delivery order and independent work

| Lane                           | Concrete output                                                                                         | Dependency or exit gate                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1. Retrieval and evaluation    | New ADR, scope/context contracts, labelled owned passages, baseline measurements and adversarial cases. | No live provider needed; freeze limits and evaluation criteria before backend/UI diverge.         |
| 2. Durable retrieved questions | Authorized context assembly, exact result citations, recovery and explicit saved-note provenance.       | Lane 1; additive compatibility, persistence and worker tests.                                     |
| 3. Connected Assistant UI      | Question-to-answer-to-source-to-note journey, responsive layouts and keyboard recovery.                 | Approved contracts; finish with the real backend and isolated built/Vite/forwarded browser paths. |
| Parallel: PDF intake           | Confined born-digital extraction with page mapping, warnings and exact evidence reuse.                  | PR #56's parser comparison, distribution rights and hostile-input tests; scans/OCR are separate.  |
| Parallel: measured performance | Repeatable application and retrieval workload with profiling and a recorded baseline.                   | Can start now; optimize measured bottlenecks and retain authorization.                            |
| Later: professional delivery   | Reviewable artifacts derived from saved work, then Word/DMS integration.                                | Explicit artifact approval/export contracts, format acceptance and connector access.              |

Keep each lane in a topic branch, coupled schemas/migrations/consumers in coherent commits, and
independent actual-diff reviews before handoff. Every PR names its exact base and current checks.
Keep documentation-only planning separate from implementation. No automatic merge or deployment.

## Acceptance and evidence

- Freeze separate development and held-out owned cases: relevant passages, repeated wording,
  conflicting versions, missing evidence, Unicode, prompt injection and restricted sources. Report
  passage recall at a fixed context budget separately from answer support and legal usefulness.
- Manually adjudicate whether citations support each material answer claim; valid byte spans alone
  are insufficient. Version any model configuration, record failures and include unanswerable cases.
  Actual provider calls need approved account/processing authorization; qualified UK/Ireland review
  remains a distinct acceptance step.
- Benchmark small, medium and stress corpora with published counts, byte sizes, hardware and
  warm/cold conditions. Record p50/p95 search and citation-opening latency, indexing lag, UI
  responsiveness, retrieval recall, context size, execution time and declared cost. Set numerical
  release budgets after the baseline; do not invent current performance or promise provider latency.
- Exercise revocation during retrieval, dispatch, result reads and note saves; unknown writes,
  cancellation, stale leases, restart and fresh restore. Caches must not reveal restricted text,
  titles, counts or prior results.
- Run applicable repository, isolated integration and complete browser checks for implementation.
  Inspect real synthetic desktop/tablet/phone renders, keyboard navigation, overflow and reduced
  motion. Retain current CSP, local assets and draft recovery.
- Demonstrate the complete task with a realistic fictional matter and publish its limitations.
  Describe public demos, live processing, Word acceptance and real firm deployment independently.

After this milestone, connect saved work to professional deliverables and a first permission-aware
enterprise source adapter. The broader [platform plan](legal-os-platform.md) remains the
destination; this proposal chooses the next useful increment without claiming feature parity.
