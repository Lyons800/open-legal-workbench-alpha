# Frontier legal operating system

Date: 5 November 2026. Status: **active full-product direction; implementation proceeds through
reviewed increments**. This plan records the user's explicit objective: a frontier legal AI
operating system with Harvey/Legora breadth, independent self-hosting and a better working
experience down to cursor, caret and text-selection behavior. Bounded increments make the work
reviewable; they do not replace that objective with a permanently reduced MVP.

The [current primary-source research](../research/frontier-legal-os-2026-11-05.md) distinguishes
advertised competitor behavior from inspected implementation and untested hypotheses. The
[platform object model](legal-os-platform.md), [architecture](../architecture/overview.md),
[domain and authorization](../architecture/domain-and-authorization.md), existing ADRs and
[design system](../../DESIGN.md) remain authoritative. This direction adds no cloud framework,
mandatory hosted dependency or replacement domain/stack.

## Exact starting point

PR #68 merged on 5 November 2026 at 03:25:32 UTC. The source baseline is `main` commit
`c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f`, schema 23. Its reviewed product head was
`507941cb3befac42e985910e05eab6f450efc6eb`. The
[consolidation record](../releases/2026-11-05-consolidated-alpha.md) preserves the original
dependency inventory, review fixes and review-time validation status. Its former schema-15 `main`
reference is the historical comparison base, not the current main schema.

Implemented source includes matter navigation, DOCX/TXT intake, immutable versions and exact
evidence, review cases/tables, governed criteria, personal tasks, optional durable assistance,
bounded retrieval, private conversations and explicitly saved notes. These are not yet an accepted
full legal OS. PDF/OCR, professional document delivery, enterprise connectors, general workflow
agents, live-model legal usefulness and independent firm operation retain separate gaps.

Current retrieval considers at most 500 ready initial DOCX/TXT extractions and supplies at most four
whole passages/8 KiB per independent question. Conversations admit at most eight attempts, 32 KiB of
literal passages and 64 KiB of transcript. These are explicit engineering bounds, not accepted
frontier legal-quality or scale limits. See
[ADR 0065](../decisions/0065-automatic-matter-retrieval.md) and the
[conversation guide](../matter-conversations.md).

## Product completeness

The destination includes intake and source collection; matter knowledge and legal research; review
tables, factual chronology and evidence; drafting, comparison and negotiation; reusable playbooks
and skills; durable agents and human assignments; collaboration and approved delivery;
Word/Outlook/DMS bridges; and firm administration, evaluation and independent operation.

A lawyer should complete three representative journeys without rebuilding context at each step:

1. Research a question, verify authority and evidence, draft a reviewed memo and deliver it.
2. Review a contract against the firm's position, negotiate exact changes and deliver an approved
   tracked document.
3. Turn a document collection into diligence findings, resolve issues with colleagues, and produce a
   cited professional work product.

The UX goal applies across these journeys. An attractive sidebar, a chat answer or a feature list
does not establish completeness or superiority.

## First assigned increment

The first bounded code increment covers the **conversation question composer and answer-to-note
title/body drafts during a successful same-owner authorization refresh**. Preserve the focused
field's permitted text, caret, selection direction and scroll only when its identity, matter, thread
and draft owner still match. Restore focus only if that field still owned focus; never steal focus
from another control. Denial or a changed identity, matter, thread or draft owner clears the
affected draft and continuity state instead of restoring it into a new owner.

This increment's code and review are separate from the plan. Its PR must identify the exact surfaces
and checks against the current backend and built/Vite/forwarded browser paths. The increment does
not establish native undo-history preservation, physical OS IME behavior, general document editing,
Word fidelity or autosave. Those remain distinct acceptance work below.

Broader source-reader selection and connected ask → inspect → save continuity follow as separately
specified increments. Add tests for observable regressions and authority/state invariants rather
than tests that merely repeat code.

## Milestone 1: a complete daily matter workspace

**Outcome:** a lawyer can ingest a realistic permitted document collection, ask and follow up,
inspect precise evidence, review in a table and preserve useful work without losing their place.

Work packages:

- Finish editor/source interaction continuity against the matrix below.
- Add bounded born-digital PDF intake, immutable page/text mapping, reading-order/extraction
  warnings and reuse of exact evidence. Scans and OCR need a separately specified profile.
- Keep source, answer, table and note context connected while retaining explicit coverage,
  private-conversation and publication boundaries.
- Evaluate the existing retrieval adapter on owned development and separately frozen evaluation
  cases before choosing query expansion, embeddings or reranking. Every added processor receives its
  own rights, policy, storage, cost and operational decision.
- Prepare permissioned real-model and qualified legal acceptance, independent of synthetic
  integration peers. Establish operational and interaction performance baselines.

**Exit:** the same end-to-end journey survives reload, restart, cancellation, lost acknowledgement,
source revocation and restore. Evidence opens the exact original/extraction/page/quotation version.
Unsupported, conflicting and absent-evidence questions remain explicit; a search miss never proves
absence. Record task completion, correction effort, material errors, claim support, coverage,
latency and cost on declared workloads. Freeze numerical release criteria before the final
evaluation; do not tune the holdout and continue calling it untouched.

Start legal-source rights and enterprise-account access discovery in this milestone so external lead
times do not block later independent implementation.

## Milestone 2: professional work products and governed legal knowledge

**Depends on:** accepted source identity, selection/context continuity, explicit saved-work
boundaries and the milestone-1 evaluation harness.

**Outcome:** reviewed analysis becomes a professional memo or negotiated document with an
inspectable factual/legal basis and an exact approved output.

Work packages:

- Introduce a versioned draft/document object through an ADR: sections, citations, attributed
  revisions, comments, reviewer decisions and explicit artifact approval/export.
- Complete the bounded document-engine investigations and actual Word round trips before adopting
  broader editing profiles. Preserve existing revisions, formatting, numbering and document history.
- Use governed precedents, criteria and playbooks through their owned publication/adoption
  boundaries; extend them only for concrete drafting/review consumers.
- Add a legal-source registry with permitted acquisition/use, jurisdiction, source type and
  authority, effective dates, update policy and coverage. Keep factual matter evidence distinct from
  legal authority and user preferences.
- Establish UK/Ireland evaluation profiles separately for England and Wales, Scotland, Northern
  Ireland and the Republic of Ireland. Treatment, exceptions, overruling and stale-law checks
  require real source coverage and qualified acceptance, not just valid quotation spans.
- Investigate Word/Outlook and the first DMS access path while the native work-product boundary
  matures; approved external writes receive exact receipts and reconciliation semantics.

**Exit:** a fictional transaction completes collection → issue list/table → cited advice memo →
targeted contract edits → approved tracked DOCX. Material propositions expose supporting authority;
edited prose does not silently inherit validated support. Word round trips pass the declared
profile, and unsupported profiles remain visible. Approvals bind exact output bytes/version; stale
approvals refuse. A blinded, qualified assessment records substantive errors and correction time
separately from mechanical document/citation correctness.

## Milestone 3: the programmable, independently operable legal OS

**Depends on:** useful authorized actions, reviewable work products, accepted identity/source
boundaries and measured end-to-end evaluation. Connector access discovery and operations work can
progress earlier at disjoint boundaries.

**Outcome:** legal work moves from intake to analysis, drafting, review and approved delivery
through one durable matter system, on customer-controlled infrastructure.

Work packages:

- Compose owned actions through explicit task plans, durable steps, inspectable runs, approvals,
  cancellation, schedules, budgets, human assignments and versioned reusable skills/playbooks. Reuse
  existing fencing, journals, accounting and outbox contracts; do not add another execution
  framework without a concrete need.
- Add one real permission-aware enterprise source adapter and one actual save-back round trip before
  generalizing the connector platform. Preserve tenant/object/version identity, ethical walls,
  revocation, source freshness, locks and unknown external outcomes.
- Add governed collaboration, notifications, intake and eventual client-facing publication through
  their own authority boundaries. A collaboration room is not a weaker alias for a matter.
- Provide observable administration, audit, account lifecycle, capacity, retention, signing/SBOM,
  support/version policy and recovery custody. Make processing locations, sub-processors and
  deployment profiles explicit.
- Verify local/customer-controlled storage and inference profiles without a mandatory hosted control
  plane. Preserve the optional managed-hosting path rather than conflating the two.

**Exit:** one task continues through intake, evidence, document production, reviewer handoff and
approved delivery. Crash/restart and uncertain external writes recover without silently duplicating
effects. Source-system revocation applies to search, history, context, results and save-back. An
unfamiliar administrator installs a versioned package on a clean supported host, performs the
accepted upgrade path, restores with independently controlled recovery custody and validates
identity/session revocation. Real firm IdP/TLS and actual permissioned connector acceptance remain
required; synthetic peers cannot complete them.

## Interaction acceptance matrix

This is proposed acceptance work, not a claim that every row already passes or that competitor
behavior has been tested.

| Area                     | Required observable behavior                                                                                                                   | Verification cases                                                                                                                                                                                                         |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cursor and affordance    | Text uses a text cursor; actions have accurate affordances; disabled, loading and read-only states remain understandable.                      | Pointer/keyboard input, boundary hit targets, selection near inline actions and drag handles.                                                                                                                              |
| Native selection         | Selecting text does not unexpectedly activate a card or lose its range; selection direction and logical offsets survive supported transitions. | Forward/backward drag, double/triple click, Shift+arrows/Home/End, paragraph boundaries, wrapped lines, tables and long passages.                                                                                          |
| Unicode and layout       | Logical selections map exactly to canonical evidence without splitting invalid boundaries.                                                     | Combining marks, emoji/graphemes, accents, ligatures, bidirectional text, tabs, line endings, zoom and reflow. Unsupported mapping refuses visibly.                                                                        |
| Caret and typing         | Asynchronous updates do not reset the caret or replace an unrelated draft; composition and browser editing behavior remain usable.             | Middle-of-text edits, IME composition, paste, undo/redo, Enter/Shift+Enter and external result arrivals.                                                                                                                   |
| Focus and return         | Source inspection, menus and dialogs return users to the correct control and preserve permitted drafts/scroll.                                 | Escape, keyboard-only journeys, Back/Forward, source close, matter switch and delayed responses. Denied data is cleared despite continuity preferences.                                                                    |
| Evidence actions         | Citation opening identifies an exact version and range; adding a quotation preserves its source binding.                                       | Repeated text, multiple extractions, stale versions, Unicode ranges and authorization changes during inspection/save.                                                                                                      |
| Responsive/accessibility | The workspace works at narrow, tablet and desktop widths without hidden actions, page overflow or inaccessible focus.                          | 320 CSS px reflow (including 400% zoom equivalent), 390/820/1440px, 200% text resizing separately from zoom, reduced motion, labels and keyboard order. Add cross-browser acceptance beyond the current Chromium baseline. |
| Feedback/performance     | Input and navigation provide immediate acknowledgement, stable layout and honest progress without invented percentages.                        | Measured input-to-paint, citation opening, search/indexing and warm/cold loading under declared hardware, source sizes and network conditions.                                                                             |

Use real backend journeys and isolated built-CSP, Vite and forwarded-localhost checks. Record
desktop/tablet/phone renders and inspect them independently. Browser/device emulation and synthetic
composition events do not establish physical-device acceptance. Separately exercise real OS IMEs,
mobile selection handles on supported physical devices, and supported screen readers with
keyboard-only and touch workflows. Record the actual OS, device, browser and assistive-technology
versions and any remaining coverage gaps. Timing targets are proposed release budgets established
from baselines before final evaluation, not present performance claims. Interruption, permission
loss and recovery are part of UX correctness.

## Frontier hypotheses beyond parity

These are product hypotheses to evaluate; current evidence does not establish competitor absence or
our superiority.

| Hypothesis                          | Test that would establish value                                                                                                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Portable, inspectable work          | A firm exports/migrates a matter and verifies its exact work-product and evidence history without our hosted account.                                                      |
| Evidence and change-impact graph    | A changed source or legal authority identifies dependent claims, notes, table cells and drafts; users deliberately update affected work with visible before/after support. |
| Controlled continuity               | Users inspect/correct personal preferences separately from confidential matter memory; cross-matter contamination and revoked-context disclosure tests fail closed.        |
| Better minute-to-minute interaction | Representative lawyers complete the same realistic tasks with less correction, navigation friction and lost selection/focus, measured against declared baselines.          |
| Verifiable independent operation    | An independent operator installs, upgrades, diagnoses and restores the shipped profile using documented instructions and independent key custody.                          |
| Whole-task quality                  | Blinded assessment shows useful completion, fewer material errors and lower total correction time at declared latency/cost; model benchmarks alone do not establish this.  |

## Delivery and acceptance discipline

Keep each intent in a small reviewable branch and coherent commits. New boundaries need explicit
ADRs; preserve historical contracts, migrations and evidence. Review the actual diffs and rendered
flows independently. Run relevant `pnpm check`, isolated integration and complete browser checks;
bind results to the exact shipped head. Add legal/model evaluations only under approved account,
processing, data and spend arrangements. No credential or real client/provider payload becomes a
fixture.

Acceptance has separate layers: source/contract correctness; extraction and Word fidelity; retrieval
and proposition support; qualified legal usefulness; complete interaction/performance; and
independent installation/operations. A pass in one layer does not fill another's evidence gap.
Compare complete tasks with fresh development/release cases and disclose tuning/coverage limits.

Current schema 23 packaging does not establish a direct old-main schema 15 → 23 Compose upgrade. The
[administrator](../../ops/self-host/compose/upgrade.md) supports exact adjacent transitions only,
plus same-ledger replacements; current packaged rehearsal covers genuine 22 → 23. Preserve all
intermediate-package identities for an accepted adjacent path. Stop every API/worker and replace
binaries together. Deployment, real processing and external delivery remain separately authorized
actions.

The complete OS remains the objective after each milestone. Promote a capability into navigation
when its stored data, authorized operations, recovery and useful completion work; keep future
capabilities explicit in planning without shipping empty controls.
