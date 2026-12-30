# Frontier legal OS research — 5 November 2026

Status: **primary-source product research and implementation gap assessment**. Sources were
inspected on 5 November 2026. Dated release entries and announcement dates are recorded below;
undated product pages are current observations, not inferred launch dates. No competitor account,
paid source, client material or live model was accessed.

This research supports the [full frontier plan](../plans/frontier-legal-os.md). The user explicitly
wants Harvey/Legora breadth, independent self-hosting and better UX down to cursor/selection
details. A first bounded code increment is a delivery step toward that goal, not a replacement goal.

## Source and evidence discipline

Official public descriptions establish advertised capabilities, release chronology and stated
limitations. They do not establish exact tenant availability, observed legal accuracy, document
fidelity, speed, security enforcement or comparative UX. No hands-on Harvey/Legora session was
available. Selection/caret requirements in the plan are our proposed acceptance criteria; they are
not observations of competitor implementation.

Repository baseline inspected: merged PR #68, `main` at `c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f`,
schema 23. GitHub records its merge at 03:25:32 UTC on 5 November. Product source head before merge:
`507941cb3befac42e985910e05eab6f450efc6eb`. The baseline includes the release review's legacy-note
extraction and UUID compatibility fixes. Merge status is not a claim of real-provider, Word,
firm-identity or independent-operation acceptance.

Inspected owning sources include [PRODUCT](../../PRODUCT.md),
[architecture](../architecture/overview.md), [roadmap](../roadmap.md),
[platform plan](../plans/legal-os-platform.md),
[retrieval ADR](../decisions/0065-automatic-matter-retrieval.md),
[conversation guide](../matter-conversations.md), [design system](../../DESIGN.md) and
[consolidation record](../releases/2026-11-05-consolidated-alpha.md). Historical planning
inventories retain their original dates; current contracts and exact implementation own current
behavior.

## Current official evidence

| Primary source                                                                                           | Source date                                      | Observed description and implication                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Harvey release notes](https://help.harvey.ai/release-notes)                                             | Latest retrieved dated entries: 4 and 3 Nov 2026 | Table sync and additional research sources; October entries include templates, agent tools, governance and monitoring. The benchmark is a living workflow system.                 |
| [Harvey II announcement](https://www.harvey.ai/blog/introducing-harvey-ii)                               | 18 Aug 2026                                      | Matter/project context, tasks, permissions, preferences and playbooks carried into agents. These are advertised capabilities, not comparative quality evidence.                   |
| [Harvey getting started](https://help.harvey.ai/articles/getting-started-with-harvey)                    | Updated 29 Oct 2026                              | Threads, Vault, workflows, history, Library and keyboard global search. The article expressly warns that rollout experiences can differ.                                          |
| [Harvey Agents](https://www.harvey.ai/platform/agents)                                                   | Undated; inspected 5 Nov                         | Parallel/scheduled execution, plan review, reusable agents and multi-format deliverables. A document-aware chat alone does not cover this scope.                                  |
| [Harvey Vault](https://www.harvey.ai/platform/vault)                                                     | Undated; inspected 5 Nov                         | Document collections, review tables, knowledge bases, connectors and cross-platform reuse. Vendor scale/accuracy statistics are not our acceptance thresholds.                    |
| [Harvey document-processing releases](https://help.harvey.ai/release-notes/category/document-processing) | Entries through 7 Oct 2026                       | Spreadsheet-formula understanding, with earlier audio, email, image and PDF processing entries. Source breadth is a material product gap.                                         |
| [Harvey UX releases](https://help.harvey.ai/release-notes/category/user-experience)                      | Entries through 26 Oct 2026                      | Consistent design and keyboard/screen-reader improvements. They do not document exact cursor/selection mechanics or comparative task performance.                                 |
| [Legora Agent](https://legora.com/product/agent)                                                         | Undated; inspected 5 Nov                         | Planning, tool execution, self-review, reusable instructions and editable outputs. The competitive shape is work completion across surfaces.                                      |
| [Legora Tabular Review](https://legora.com/product/tabular-review)                                       | Undated; inspected 5 Nov                         | Document rows/prompt columns, source inspection, reusable templates, collaboration, reviewed/locked cells and integrated questions.                                               |
| [Legora Editor](https://legora.com/product/editor)                                                       | Undated page; demo labelled 6 Nov 2025           | Analysis/review becomes drafts, collaborative refinement and styled Word exports. The demo date is not a current feature-release date.                                            |
| [Legora Word add-in](https://legora.com/product/word-add-in)                                             | Undated; inspected 5 Nov                         | Drafting, redlining, playbooks and selected-text actions within Word. Actual format preservation remains untested here.                                                           |
| [Legora Outlook add-in](https://legora.com/product/outlook-add-in)                                       | Undated; inspected 5 Nov                         | Thread summarization, draft replies and matter/project email/attachment capture. No send authorization or access is implied.                                                      |
| [Legora integration page](https://legora.com/product/integrations)                                       | Undated; inspected 5 Nov                         | Source permissions, ethical walls, versioned save-back and audit. Its FAQ states functionality and availability vary by integration.                                              |
| [Your iManage, in Legora](https://legora.com/blog/your-imanage-in-legora)                                | 2 Oct 2026, official blog index                  | Finding and working with iManage documents and saving edits back. Real connector acceptance must examine actual endpoint permissions and uncertain writes.                        |
| [Introducing Skills](https://legora.com/blog/introducing-skills)                                         | 5 Oct 2026, official blog index                  | Reusable team processes/preferences. This supports a governed instruction layer over owned actions rather than another chat prompt store alone.                                   |
| [Ontological Legal Research](https://legora.com/blog/introducing-ontological-legal-research)             | 29 Oct 2026                                      | US-first connected-source research. Proposition-level citator information is forthcoming; do not infer shipped UK/Ireland citator coverage.                                       |
| [Legora BAR](https://legora.com/bar/oct26)                                                               | October 2026                                     | Whole legal tasks evaluated inside its harness against professional rubrics. Dynamic numeric results were not available in the inspected text, so no numeric ranking is asserted. |

The [Legora official blog index](https://legora.com/blog) supplied the 2/5 October update dates. Its
latest retrieved product entry was 29 October. Harvey's November entries were the latest dated
entries retrieved, not proof that no other release or limited rollout exists. We do not infer that
self-hosting is impossible for either vendor from the inspected public materials.

## Capability gaps against the merged implementation

| Capability                 | Current repository baseline                                                                                    | Material remaining work                                                                                                                            |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matter context             | Private conversations, frozen previews, saved evidence and explicit notes with complete inherited restrictions | Governed persistent preferences, broader useful context, general task/run inspector and evidence-based answer-quality acceptance.                  |
| Source coverage            | Ready DOCX/TXT originals/extractions and bounded worker; exact UTF-8 evidence                                  | Product PDF/page mapping, OCR profile, email/spreadsheet intake, rich document fidelity and source collections.                                    |
| Retrieval                  | At most 500 ready initial extractions; ranked prefix of four whole passages/8 KiB; small owned evaluation      | Representative recall/support measurements, richer retrieval where evidence justifies it, declared coverage and larger workload acceptance.        |
| Conversations              | Eight admitted attempts, bounded transcript/passages, private history and explicit note publication            | Measured usefulness, controlled long-running continuity, user preference/matter-memory separation and broader interaction acceptance.              |
| Legal research             | Jurisdiction profiles and evaluation/admission tooling; no accepted external legal corpus                      | Permitted acquisition, source dates/authority/treatment, updates, exceptions and qualified UK/Ireland review.                                      |
| Review tables              | Criteria Library, manual review, optional cell/batch assistance, explicit human saves and immutable provenance | Scale/quality acceptance, richer connected synthesis, collaborative assignment and professional outputs.                                           |
| Document work product      | Versioned notes, targeted proposals, private candidates and independent comparison                             | Accepted draft/editor object, professional export, exact approval, broad tracked-DOCX/Word fidelity and complete negotiated-document workflow.     |
| Legal OS execution         | Durable ingestion and specific fenced model workflows, shared accounting and recovery                          | Composable plans/tools, schedules, skills, human handoffs, monitoring and external-action reconciliation across workflows.                         |
| Enterprise ecosystem       | Internal OIDC/session/policy boundaries and exact local source restrictions                                    | Permission-aware real connectors, save-back, firm identity lifecycle, Word/Outlook bridges, client collaboration and operational acceptance.       |
| Independent operation      | Native/container/Compose packaging and synthetic recovery/administration evidence                              | Independent clean-host operator, real IdP/TLS, version/upgrade support, key custody, capacity and accepted customer-controlled inference profiles. |
| Minute interaction quality | Existing design/focus/selection rules, Chromium regressions and responsive layouts                             | Exhaustive caret/selection/IME/undo and cross-browser matrix; measured complete-task ergonomics and latency.                                       |

These gaps describe acceptance work, not an instruction to discard existing code. The modular
monolith, common authorization, immutable evidence, durable workers and explicit publication
boundaries are assets to preserve.

## Recommendation and uncertainty

The [plan](../plans/frontier-legal-os.md) sequences three dependent outcomes: a complete daily
matter workspace; professional work products with governed legal knowledge; then a programmable,
independently operable legal OS. Account/source-rights discovery, independent-operation preparation
and disjoint UI work can proceed earlier in parallel. Each outcome needs coherent small PRs,
independent actual-diff/rendered review and evidence for the exact shipped head.

Potential beyond-parity strengths are portable verifiable work, explicit change-impact analysis,
controllable context/memory, exceptionally reliable interaction and independently demonstrable
operation. They are hypotheses. Establish them through whole-task, qualified and independent
evaluation rather than vendor marketing, test counts, appearance or model leaderboard claims.

Mechanical citation validity is not proposition support. Owned HTTPS peers are not live-provider
acceptance. Rights to read content do not automatically establish rights to index, redistribute or
send it to a processor. UK/Ireland profiles need separately assessed source coverage, dates,
neighboring-jurisdiction cases and qualified review. Real data/account/model calls require explicit
processing authorization and spend controls.

The direct old-main schema-15 → schema-23 Compose upgrade remains unsupported. The
[upgrade owner](../../ops/self-host/compose/upgrade.md) supports exact adjacent transitions and
same-ledger replacement; its current genuine packaged rehearsal is 22 → 23. This research does not
authorize a deployment, migration, external send or change to that contract.
