# Harvey and Legora: current capability and workspace comparison

Research checked **28 October 2026** against official public pages, product announcements, help
material and vendor-published product images. Repository comparison uses baseline
`521142892c1749a6a2b97368c1a55071d4d3f2a6`, including the web fidelity milestone, before the
private-case admission connection. Read alongside [PRODUCT](../../PRODUCT.md), the
[roadmap](../roadmap.md) and [web fidelity decision](../decisions/0023-web-extraction-fidelity.md).

## Method and limits

The feature evidence below establishes what each vendor publicly documents or markets. It does not
establish contractual entitlement, availability in a particular tenant, UK/Irish legal quality,
latency, preservation fidelity, or independently measured performance. No authenticated account,
client document, upload, live agent execution or customer integration was used. Some Harvey help
articles are publicly indexed but redirect direct visitors to authentication; those observations are
identified as indexed documentation. Product images were retrieved from the official pages' linked
CDNs and visually inspected in temporary storage. Images and video files are not copied into this
repository. An image proves the presented layout, not the behavior behind its controls.

Harvey's help material explicitly warns that Harvey II is rolling out and screenshots can differ
between accounts. Its public release notes report an October 14 navigation/design refresh, rebuilt
Spaces, custom agents and cross-surface changes. Older Assistant/Vault-only comparisons therefore
understate its current direction. Legora's October 14 integration announcement explicitly describes
phased rollout; a listed integration is not proof that every operation is available everywhere.
[Harvey getting started](https://help.harvey.ai/articles/getting-started-with-harvey),
[Harvey release notes](https://help.harvey.ai/release-notes),
[Legora integration announcement](https://legora.com/newsroom/legora-launches-integration-ecosystem-spanning-the-enterprise-legal-stack).

## Capability gaps against the implemented workbench

Our implemented scope is concentrated in matter/source access, DOCX/text ingestion, immutable exact
evidence, manual review, optional configured model assessments, human promotion and scoped browser
fidelity records. Private evaluation, original-extraction reproduction and scorecards also exist as
offline tooling. These are engineering capabilities with stated limits; green synthetic tests do not
establish legal acceptance. The following gaps follow the implementation and delivery record, not a
percentage of an assumed finite platform.

| Capability                          | Harvey public evidence                                                                                                                                                                                                                                                                                      | Legora public evidence                                                                                                                                                                                                                                                                                     | Workbench baseline and material gap                                                                                                                                                                                        |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matter/project context              | Harvey II places files, people, tasks, permissions and history inside Spaces. [Announcement](https://www.harvey.ai/blog/introducing-harvey-ii).                                                                                                                                                             | Project navigation groups Agent, Files, Tabular Review and Editor; aOS describes shared context and knowledge. [aOS](https://legora.com/product/aos).                                                                                                                                                      | Matter/source/review navigation and access exist. Shared artifact home, parties, assignments, activity and global work search remain ahead.                                                                                |
| Document drafting and delivery      | Browser artifact editing is visible in its published images; Word supports drafting and suggested tracked edits. [Editing architecture](https://www.harvey.ai/blog/building-an-agent-for-complex-document-drafting-and-editing), [current playbook workflow](https://www.harvey.ai/blog/contract-playbook). | Browser Editor creates cited working documents, supports collaborative refinement and Word export with house styles; Word add-in supports drafting/redlining. [Editor](https://legora.com/product/editor), [Word](https://legora.com/product/word-add-in).                                                 | Read-only original preview, extraction and findings exist. Durable editable work product, targeted proposals, accepted/rejected redlines and reviewed DOCX export remain absent. Engine research is not a shipped editor.  |
| Large-set diligence                 | Vault documents bulk extraction, review tables, table synthesis and shared sources. Its scale numbers are vendor claims. [Vault](https://www.harvey.ai/platform/vault).                                                                                                                                     | Documents become rows and prompts become columns; cells expose sources, and reviews have collaborative controls. [Tabular Review](https://legora.com/product/tabular-review).                                                                                                                              | Small bounded review cases and criteria exist. A real multi-document table, typed cells, batch execution, sorting/filtering and cell-level human decisions remain ahead.                                                   |
| External legal research             | Knowledge combines legal/regulatory sources; a published UK–Ireland source list includes legislation and Irish decisions/regulators. [Knowledge](https://www.harvey.ai/platform/knowledge), [source list](https://www.harvey.ai/blog/100-knowledge-sources-available-in-harvey).                            | Legal Research markets jurisdiction-aware research, ranked authority, verification and exact passages; FromCounsel is among its listed sources. [Research](https://legora.com/product/legal-research).                                                                                                     | Jurisdiction profiles are metadata, not a research service. Rights-cleared acquisition, updates, authority/effective-date handling, cited research and research-to-memo require implementation and local legal evaluation. |
| Reusable firm expertise             | Library contains workflows, tables, prompts, playbooks and examples; agents can reuse firm standards. [Library, indexed help deployment](https://help-harvey.vercel.app/articles/library), [Agents](https://www.harvey.ai/platform/agents).                                                                 | Skills encode processes/preferences with visible instructions and controlled sharing; Word playbooks include positions and fallbacks. [Skills](https://legora.com/product/skills), [Word](https://legora.com/product/word-add-in).                                                                         | Supplied review instructions/plain-text playbooks exist. Managed shared libraries, precedent/clause retrieval, reusable governed playbook versions and publishing are missing.                                             |
| Agent/workflow composition          | Builder, scheduled agents, parallel work, plan approval and human intervention are marketed. [Agents](https://www.harvey.ai/platform/agents).                                                                                                                                                               | Agent plans/executes/reviews/delivers; Workflows compose review, search and drafting. [Agent](https://legora.com/product/agent), [Workflows](https://legora.com/product/workflows).                                                                                                                        | Durable ingestion and a specific assessment workflow exist. General tool orchestration, reusable workflow authoring, schedules and human/agent task handoffs remain ahead.                                                 |
| Collaboration and client delivery   | Spaces share vaults, artifacts and workflows with resource controls and guests. [Spaces](https://www.harvey.ai/platform/spaces).                                                                                                                                                                            | Portal markets branded client workspaces, controlled publication, shared tables and co-authoring. [Portal](https://legora.com/product/portal).                                                                                                                                                             | Attributed immutable review history exists. Live co-authoring, comments, assignments, notifications, guests and externally published resources remain ahead.                                                               |
| Task tracking and intake            | Tasks, templates, comments and notifications connect human and agent work; Intake adds routed request queues. [Orchestration](https://www.harvey.ai/platform/legal-work-orchestration), [Intake](https://www.harvey.ai/platform/intake).                                                                    | Lists supports closing checklists, assignments, due dates and activity; Intake turns channel requests into tracked tasks. [Lists](https://legora.com/product/lists), [Intake](https://legora.com/product/intake).                                                                                          | Background job/assessment status exists. It does not yet constitute a matter task model, owner/reviewer queue, closing checklist or business request portal.                                                               |
| DMS and Microsoft integration       | Connector library lists iManage, NetDocuments, SharePoint/OneDrive, Outlook and Teams; custom MCP and per-tool confirmation controls are described. [Connectors](https://www.harvey.ai/platform/connector-library).                                                                                         | October iManage Cloud integration describes user-scoped search, linked matter documents and reviewed save-back as a new version/document. Outlook saves messages/attachments to projects. [iManage](https://legora.com/blog/your-imanage-in-legora), [Outlook](https://legora.com/product/outlook-add-in). | Interfaces/research exist; no live DMS/Microsoft connector or Word/Outlook bridge is implemented. Permissions, version conflicts and uncertain external writes must survive the first round trip.                          |
| Regulatory monitoring               | Horizon Scanning presents scans, relevance triage and follow-on drafting. [Horizon Scanning](https://www.harvey.ai/platform/horizon-scanning).                                                                                                                                                              | Monitors scopes jurisdiction/topic/source coverage and supports triage, ownership and reports. [Monitors](https://legora.com/product/monitors).                                                                                                                                                            | No monitoring acquisition, change detection, digest, owner assignment or regulatory alert workflow exists.                                                                                                                 |
| Contract portfolio intelligence     | Contract Intelligence combines review queues, precedent comparison, obligations and portfolio reporting. Its announcement describes design-partner development. [Product](https://www.harvey.ai/platform/contract-intelligence), [launch](https://www.harvey.ai/blog/introducing-contract-intelligence).    | Tabular Review/Lists offer relevant component workflows; the inspected sources do not establish full equivalent contract-lifecycle coverage.                                                                                                                                                               | Individual evidence-backed review exists. Contract intake, negotiated-position analytics, renewals and portfolio risk reporting remain ahead.                                                                              |
| Mobile and cross-surface continuity | October notes describe mobile custom agents and continuing Word/Outlook threads in the web app. [Release notes](https://help.harvey.ai/release-notes).                                                                                                                                                      | Mobile page describes synchronized agent history and document question answering. [Mobile](https://legora.com/product/mobile-app).                                                                                                                                                                         | Responsive browser behavior exists. No native mobile/macOS application or cross-add-in thread continuity is shipped.                                                                                                       |
| Administration and operation        | Command Center markets adoption analytics, SCIM profile sync and access management. [Command Center](https://www.harvey.ai/platform/command-center).                                                                                                                                                        | Security page describes SSO, retention controls, governance visibility and optional customer-managed keys. [Security](https://legora.com/security).                                                                                                                                                        | Configurable OIDC/session and source-policy foundations exist. Supported firm administration, provisioning, operator console, retention/backup/restore acceptance and installation/upgrade packaging remain ahead.         |

Neither the examined public product pages nor this research establish a generally available,
independently self-hostable open-source distribution for either competitor. That is a **not
verified** finding, not proof no enterprise deployment option exists. Our Apache-2.0 code and
independent-operation requirement offer a credible direction only after clean-host installation,
upgrade/restore and day-to-day firm administration are demonstrated.

### An implementation lesson beyond the screenshots

Harvey's engineering account describes replacing one-shot chunk editing with narrow tools over an
in-memory document, keeping an immutable original alongside a mutable working copy. Its agent can
inspect a diff before completion; deterministic code handles XML and edit generation. The post
distinguishes OfficeJS application of tracked changes from its browser DOCX service. This supports
testing structured editing tools and deterministic preservation beneath the model. It supplies no
open implementation or proof that an arbitrary DOCX round trip is lossless. Our own adoption gates,
version checks and Word interoperability evidence remain necessary.
[Harvey drafting/editing engineering post](https://www.harvey.ai/blog/building-an-agent-for-complex-document-drafting-and-editing).

## What their workspaces actually present

These are observations of vendor-published visuals. Availability, responsiveness, accessibility,
error recovery and action semantics were not exercised. The inference after each observation is
ours. Marketing backdrops, shadows and cropped screenshots are not application design requirements.

### Harvey: matter home, artifact canvas and a context inspector

The **Harvey II matter home** shows a persistent global left rail with new work, agents, vaults,
recents and Spaces. The central header names the matter and client-matter number; tabs switch Home,
Tasks, Vaults, Agents and Library. A matter-scoped composer sits above source collections and
agents, with activity in a right column. **Implication:** a user can establish where work belongs
before choosing the tool; navigation separates global resources from current-matter work.
[Official context image](https://cdn.sanity.io/images/07s0r5r6/production/4167219ed9f38352d1f9c17c35bcc9e274e81799-3840x2160.png),
[announcement context](https://www.harvey.ai/blog/introducing-harvey-ii).

The published **memo workspace** uses a narrow global rail, conversation at left, a wide document
canvas in the middle and a right progress/context inspector. The artifact has a title, version,
share/export controls and editing toolbar. The inspector separates Sources, Memory and Output and
shows agent, knowledge source and model properties. **Implication:** the deliverable has an identity
and working surface separate from the messages that produced it. A reviewable context panel can
explain inputs without consuming the document canvas.
[Official artifact/context image](https://cdn.sanity.io/images/07s0r5r6/production/eab6296539ad7e6a330c347f76ff1b4feacc6256-3840x2160.png).

The **agent response workspace** puts completed steps above Outputs/Sources tabs; output files have
document types and explicit save/download actions. **Implication:** show recoverable execution state
and concrete artifacts beside the conversation. Our existing run inspector is a useful foundation,
but it does not yet provide general deliverable management.
[Official agent image](https://cdn.sanity.io/images/07s0r5r6/production/4b892794383b1f36a611b3b6513adf4f93f37af6-4110x2310.png).

A separately inspected **shared-space visual** groups Data, Artifacts and Tools, identifies the
connected organization, and offers a guest-view preview alongside invite/customization controls. It
is useful evidence of sharing presentation, but its exact UI vintage is not established; do not
treat it as the newest Harvey II navigation. **Implication:** make publication boundaries and what
the recipient can see inspectable before external sharing.
[Official shared-space image](https://cdn.sanity.io/images/07s0r5r6/production/f54973dfa505e062a694165a9c94e5dcc482aa0c-2400x1350.png),
[current Spaces description](https://www.harvey.ai/platform/spaces).

### Legora: project tools, structured review and plan approval

The **aOS project visual** shows global Create/Search/Library/Legal Sources/Database followed by
project navigation with Agent, Files, Tabular Review and Editor. Its private context is visibly
labelled; the composer offers Source, Tools and Skills. **Implication:** context and tool selection
are explicit, while several legal working surfaces share the same project. Do not add destinations
to our navigation until they provide functioning end-to-end work.
[Official project image](https://framerusercontent.com/images/xqx2lTd5Zevf2YBQwez8nFBv1Mc.webp),
[aOS page](https://legora.com/product/aos).

The **Tabular Review configuration visual** keeps an artifact title and Add document/Add
column/Templates toolbar above a dense grid. A local column editor contains label, output format and
prompt while leaving the underlying table visible. The **review-mode visual** replaces the grid with
a document list and a focused question/answer/reasoning pane, citation chips and flag/reviewed
controls. **Implication:** separate batch overview from focused inspection, retain position, and
make the decision target unambiguous. A model explanation is displayed rationale, not independently
verified reasoning or hidden chain-of-thought.
[Official column image](https://framerusercontent.com/images/cquTP5ZBHhjQEau1l5TeWpunAo.webp),
[official review image](https://framerusercontent.com/images/ZzNWshwoUR7y3rcdZxIjA1WUr0.webp),
[product behavior](https://legora.com/product/tabular-review).

The **Editor visual** centers a document with a conventional compact formatting toolbar, editing
mode, collaborator selections/cursors and a contextual instruction composer. The **workflow visual**
shows numbered steps, typed tool/input chips and an explicit reference to the prior step's output,
with Share and Run controls. **Implication:** direct artifact manipulation and inspectable
dependencies complement natural-language orchestration; a chat box alone is not the complete
workspace.
[Official Editor image](https://framerusercontent.com/images/r6dCLQe22hd6xOUQrdnTUc2xq4.png),
[official workflow image](https://framerusercontent.com/images/g1VoOVkAsjjtW2P822X4dGno.webp).

The **Agent plan visual** presents a named drafting plan, completed/upcoming tasks and distinct View
plan/Approve plan actions inside a conversation. **Implication:** preview the concrete inputs, scope
and intended result before consequential execution. A displayed percentage is not evidence of
accurately measured remaining work; our progress should retain observed states.
[Official plan image](https://framerusercontent.com/images/j04OPFZnGFUIXQIl6prrezAyAuA.webp),
[Agent description](https://legora.com/product/agent).

## Consequences for the current admission milestone

The chosen boundary connects a complete authorized browser-history export to an existing sealed
private DOCX case through explicit **offline** admission. It does not add a web case registry or
admission form. The following are our engineering applications of the comparison and existing
evidence boundaries; neither competitor's marketing dictates a broad workspace redesign.

1. Retain the existing matter/source comparison. Export its complete history, including partial,
   sampled, excluded and discrepant observations. Do not let an operator pick only favorable
   records, silently select the latest review or replace history with a pass flag.
2. Bind every sealed case source role explicitly to an exported source snapshot. Require the exact
   original bytes, extracted text, parser/configuration and ordered warnings to match, with a fresh
   mechanical rerun of the retained originals. Matching filenames or text alone is insufficient.
3. Keep the saved comparison, the sealed source/case binding and the operator's admission decision
   distinct. Record the declared purpose, actor, time, authority reference and rationale separately.
   These fields do not authenticate offline authority, legal suitability, reviewer qualifications,
   rights or holdout independence.
4. Preserve complete supplied histories and web IDs in the private artifact, with original and
   extraction identities distinct. The export is complete **at export time**, not continuously
   synchronized. Its digest cannot prove an unaltered provenance chain or enforce later revocation
   after download.
5. Make the browser download's privacy scope explicit: source text, review findings and principal
   identifiers are included. Present verbose hashes in labelled details while keeping the existing
   comparison readable and its access revalidation intact.
6. A future case-scoped web admission workspace can add a named case artifact and inspectable
   decision flow. That requires its own persisted authority, history, stale-input and revocation
   design; it is follow-on work, not the acceptance criterion of this bounded connection.

## Prioritized follow-on work

These are engineering/product recommendations, not vendor parity commitments or delivery estimates.

| Order                                              | Milestone                                                            | Observable exit and reason                                                                                                                                                                                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current                                            | Complete web-history export and offline exact private-case admission | Authorized browser download retains every source observation; an offline command verifies actual retained DOCX bytes, binds every source role and complete history to the sealed case, and records an explicit scoped decision. No web case registry or admission UI is implied. |
| Next complete lawyer deliverable                   | Review → targeted edit proposal → approval → tracked-change DOCX     | Real source-bound edits and reviewed Word delivery, verified against our preservation gates. This closes the largest gap between inspection and useful professional output.                                                                                                      |
| In parallel with access discovery                  | Supported self-host installation and one Microsoft/DMS proof         | Clean-host install, upgrades and restore; then a user-scoped SharePoint or iManage round trip with version conflicts, revocation and reviewed save-back. Operational independence must be usable.                                                                                |
| First platform expansion                           | Matter artifact home and structured review tables                    | Persisted artifacts and reusable criteria with batch progress, typed cells and exact source inspection. Start from one real diligence task instead of an empty platform shell.                                                                                                   |
| Then                                               | Rights-cleared UK/Ireland research-to-memo                           | Actual source acquisition/update rights, jurisdiction/effective-date handling, proposition citations and lawyer-reviewed output. Narrow legal coverage can be explicit without pretending US demonstrations validate it.                                                         |
| After repeated workflows reveal reusable structure | Governed firm library, workflow composition and collaboration        | Versioned playbooks/templates, inspectable runs and approvals; then assignments/comments/notifications and explicit client sharing. Avoid building a general agent framework before concrete workflows need it.                                                                  |

The strongest common product lesson is that source context, execution and the resulting work product
remain connected across surfaces. Preserve our exact identity and authorization discipline while
making that connection easy to see and continue. Copying a competitor's sidebar would not create the
drafting engine, legal content rights, enterprise integrations or legal acceptance that make its
destinations useful.
