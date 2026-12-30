# Legal operating-system structure and workspace direction

Research checked **28 October 2026**. This note answers the expanded product direction: a coherent,
self-hostable legal operating system, with Legora's quiet project navigation and Harvey's
matter-scoped work organization as references. Read beside the broader
[capability comparison](legal-workspaces-2026-10.md), [product](../../PRODUCT.md),
[design system](../../DESIGN.md) and [architecture](../architecture/overview.md).

## Evidence and limits

Sources are current official product pages, vendor announcements and their linked public images.
Four product images were downloaded into temporary storage and visually inspected: Legora's aOS
project, focused review and Editor, and Harvey II's matter home. No authenticated product account,
client material, tenant configuration or execution was used. Images establish the presented layout;
they do not establish interaction behavior, accessibility, speed or general availability. No vendor
images or other proprietary assets were added to this repository.

The implementation comparison uses repository head `0e44502`, after web-history export and offline
private-case admission. Our application has matters, sources, exact evidence, review cases,
configured assessment execution and fidelity review. Offline admission and scorecards are not web
case-management features. There is no general-purpose legal agent, drafting editor, legal-source
service, shared firm library, connector catalog or supported installation distribution yet.

Public descriptions change faster than navigation screenshots. Harvey's current help endpoints
redirected to authentication during this research; indexed help was available, but is weaker
evidence than exercising a configured account. Legora's 14 October integration announcement
explicitly says integrations are rolling out in phases. Do not convert a marketed connector or
screen into a contractual availability claim.
[Legora announcement](https://legora.com/newsroom/legora-launches-integration-ecosystem-spanning-the-enterprise-legal-stack),
[Harvey indexed Vault update](https://help-harvey.vercel.app/release-notes/vault-thread-sharing-refresh).

## Separate five kinds of structure

The useful synthesis is an information architecture with distinct ownership and scope. It is not a
union of both vendors' sidebar labels.

| Layer                            | Examples in the references                                                   | Meaning for this product                                                                                                            |
| -------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Firm/global navigation           | Project or Space directory, search, reusable library, external legal sources | Find work and approved resources across the firm, subject to current source permissions.                                            |
| Matter/project navigation        | Matter home, files or Vaults, reviews, tasks, outputs                        | A persistent context boundary for the actual work, people and access restrictions.                                                  |
| Working surfaces                 | Agent, structured table, source reader, document editor                      | Different interfaces over authorized inputs and durable work product.                                                               |
| Reusable resources and artifacts | Playbooks, skills, templates, documents, tables, saved runs                  | Named, versioned objects with owners, provenance and explicit sharing.                                                              |
| Configured platform capabilities | Models, connections, content licenses, identity, governance                  | Operator or administrator configuration; neither architecture layers nor unconfigured adapters are functioning lawyer destinations. |

In particular, **Context & Knowledge**, **Data & Integrations** and **Agentic Harness** on Legora's
aOS page describe architectural layers. The inspected application sidebar does not demonstrate those
phrases as separate destinations. Its visible review tool is **Tabular Review**, not a separately
established time-review application. Time and billing appears in integration marketing; it should
not be inferred from the review label. [aOS](https://legora.com/product/aos),
[integration categories](https://legora.com/product/integrations).

## Legora's presented information architecture

The inspected
[official project image](https://framerusercontent.com/images/xqx2lTd5Zevf2YBQwez8nFBv1Mc.webp)
shows these visible levels:

```text
Firm identity
Create new
Search
Library
Legal Sources
Database
Projects
  Selected project / Private
    Agent
    Files
    Tabular Review
    Editor
  Other projects
  All projects
```

The project name remains above the workspace; a privacy badge sits near the composer. The composer
has Source, Tools and Skills controls. Neutral backgrounds, restrained selected-row fill and simple
icons leave most contrast for the work. The image is perspective-cropped: it does not prove exact
spacing, responsive behavior or every sidebar control.
[Image context](https://legora.com/product/aos).

The following meanings are established to different degrees:

| Presented item          | What the official evidence supports                                                                                          | What remains unverified                                                                                                                                                      |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projects / All projects | A visible directory and selected-project hierarchy.                                                                          | Full project lifecycle, metadata model, grouping and permissions from the screenshot alone.                                                                                  |
| Files                   | A project-level file working area. Integrations describe finding documents and reviewed save-back with history.              | Which exact imports, formats and save-back operations are enabled in a particular tenant.                                                                                    |
| Agent                   | A project tool that can use explicit sources, tools and skills.                                                              | The displayed default project context does not prove unrestricted access or autonomous completion.                                                                           |
| Library / Skills        | Reusable instruction resources; the Skills page describes inspectable instructions, sharing controls and matter permissions. | A complete taxonomy of every object under Library.                                                                                                                           |
| Legal Sources           | A global visible entry; Legal Research describes jurisdiction-aware sources and passage citations.                           | Rights, coverage and freshness for our target England/Wales, Scotland, Northern Ireland and Ireland.                                                                         |
| Database                | A visible global entry.                                                                                                      | Its precise data model and behavior: this research does not establish that it is a clause bank, relational database, firm-wide document store or a general database builder. |
| Tabular Review          | Documents become rows, prompts become columns; expanded cells show sources; review mode supports human decisions.            | Scale, accuracy and throughput are vendor claims until measured.                                                                                                             |
| Editor                  | A durable document surface connects analysis, refinement and Word export; the page describes co-authoring and house styles.  | DOCX preservation and tracked-change interoperability across arbitrary originals.                                                                                            |

[Skills](https://legora.com/product/skills),
[Legal Research](https://legora.com/product/legal-research),
[Tabular Review](https://legora.com/product/tabular-review),
[Editor](https://legora.com/product/editor),
[integrations](https://legora.com/product/integrations).

The focused review image uses a document list on the left and one question, answer, displayed
rationale and citations on the right, with Flag and Reviewed controls near the decision target. It
keeps the review artifact title visible above both. The Editor image gives the document most of the
screen, keeps formatting controls compact, and places a contextual instruction field below the
working text. These observations favor a stable document/table identity and localized decision
controls over a dashboard of unrelated cards. A displayed rationale is not hidden model
chain-of-thought or independent verification.
[Official focused review image](https://framerusercontent.com/images/ZzNWshwoUR7y3rcdZxIjA1WUr0.webp),
[official Editor image](https://framerusercontent.com/images/r6dCLQe22hd6xOUQrdnTUc2xq4.png).

## Harvey's presented information architecture

The inspected
[Harvey II matter-home image](https://cdn.sanity.io/images/07s0r5r6/production/4167219ed9f38352d1f9c17c35bcc9e274e81799-3840x2160.png)
separates a global rail from a current-matter header and local tabs:

```text
Global rail                           Selected matter / Space
  New Thread                            Client matter reference + title
  Agents                                Home | Tasks | Vaults | Agents | Library
  Vaults                                Matter-scoped composer
  More                                  Source collections / Vaults
  Apps                                  Agents attached to this Space
  Recents / View History                Activity with current work state
  Spaces / View Spaces
  User identity
```

The image shows Contract Intelligence under Apps; it does not establish that arbitrary third-party
apps can be installed there. Home groups resources and resumable work instead of making the user
choose an empty tool first. Task activity and source collections coexist without becoming the same
object. Harvey's announcement describes Spaces carrying people, documents, tasks, history and
permissions; that is a vendor product description, not a substitute for our own authorization model.
[Harvey II announcement](https://www.harvey.ai/blog/introducing-harvey-ii).

| Harvey concept    | Evidence-supported role                                                                                            | Design consequence for us                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Space             | Matter/project context and shared resources; public Spaces marketing also covers cross-organization collaboration. | Keep a matter as the current domain boundary; do not add a second ambiguous Space identity or silently widen sharing.             |
| Vault             | Document collection and bulk analysis, distinct from a matter and from an individual output.                       | Start with our source collection. Add collection identities only when a real many-document workflow requires them.                |
| Agents            | Reusable specialist work, plan review, scheduling and parallel execution are marketed.                             | Keep a configured assessment run distinct from a general agent and from a human task.                                             |
| Library           | Indexed help describes reusable workflows, prompts, tables, playbooks and examples.                                | Introduce governed resource versions when there is a real reuse flow; avoid a placeholder catalog.                                |
| Tasks             | Named work can be assigned to people or agents, with comments, notifications and templates.                        | A task needs ownership, input/output references and lifecycle. A worker job is execution machinery, not a business task.          |
| Command Center    | Firm adoption analytics, SCIM profile attributes, benchmarking and access management.                              | Separate administrator/operator concerns from a lawyer's matter home. Our local worker status is not a Command Center equivalent. |
| Connector Library | Administrator-enabled external tools and custom MCP; operations differ per connector.                              | Capability discovery must disclose configured state and permissions, rather than treating every installed adapter as authorized.  |

[Vault](https://www.harvey.ai/platform/vault), [Agents](https://www.harvey.ai/platform/agents),
[indexed Library documentation](https://help-harvey.vercel.app/articles/library),
[Legal Work Orchestration](https://www.harvey.ai/platform/legal-work-orchestration),
[Command Center](https://www.harvey.ai/platform/command-center),
[Connector Library](https://www.harvey.ai/platform/connector-library).

Sharing deserves its own visible state. The indexed 14 October Vault update reports that new
Vault-related threads stay in personal History until explicitly added to the Vault, with phased
rollout through 28 October. That is a useful reminder that using matter material and publishing work
to a team are different actions; it is not permission to duplicate that vendor's exact sharing
semantics without a product decision.
[Indexed release note](https://help-harvey.vercel.app/release-notes/vault-thread-sharing-refresh).

## Recommended structure for Open Legal Workbench

This is our proposed architecture, not a claim about undisclosed competitor internals.

1. Keep the current **Matter** identity and access boundary. Describe broader projects as a future
   product/domain decision, rather than renaming database entities because another sidebar says
   Projects or Spaces. A client matter, knowledge project and private scratch space may eventually
   have materially different policy and retention requirements.
2. Build a stable application frame: firm/product identity, searchable matter directory, selected
   matter navigation and account controls. Give the current matter a home with real sources and
   saved reviews, a visible jurisdiction/reference, and explicit actions to continue work.
3. Keep **Home, Sources and Reviews** as the first live destinations. Sources includes original,
   extraction, evidence and fidelity work. Reviews includes criteria, findings, assessment progress
   and inspection. Do not label the existing one-case assessment runner Agent, nor call a source
   preview Editor. A future Tools menu can contain only configured end-to-end capabilities.
4. Introduce **Work product** through real edit proposals and reviewed DOCX delivery. Original
   sources, artifact versions, proposals and approvals remain distinct. Display the artifact title,
   version, state and provenance wherever an output opens.
5. Add **Tasks** when assignments and handoffs are implemented; derive execution progress from real
   runs, not invented completion percentages. Add reusable **Library** objects with versioned
   publication and current source authorization. **Legal Research** needs a separately
   rights-cleared corpus and jurisdiction/effective-date checks. **Connections** belongs with
   explicit setup and per-operation disclosure. Do not add empty navigation rows for these future
   capabilities.

The first slice should deliver a useful matter home and the navigation foundation together. Its
cards or lists must be derived from authorized current source and review reads, with independent
loading/error states and direct links to concrete objects. A recent review means a real persisted
record with its actual timestamp; it must not imply an audit feed or unread-task queue. Current
source restrictions still apply when rendering counts, filenames, review titles and shortcuts.

### Transfer the visual principles, retain our own system

The preferred reference supports a restrained light rail, compact type, quiet borders, small
consistent icons, strong active-row indication and generous space for the working artifact. Our
existing locally hosted Public Sans/Source Serif system already supports this direction. Continue it
instead of copying proprietary assets, brand treatment or pixel measurements from perspective
marketing renders.

- One persistent location cue: current matter, local section and selected object. Back/Forward,
  reload and copied links should restore that location without replaying mutations.
- Prefer a sidebar with clear scope groups over two unrelated top-level navigation systems. Collapse
  to a keyboard-accessible drawer on smaller widths; keep the working content readable.
- Show source and privacy context where work starts. Keep exact hashes and parser details in
  labelled inspection views, while filenames, status and the next useful action remain prominent.
- Separate overview from focused work. A home helps resume; opening a review should give the actual
  review most of the width. Do not permanently reserve empty conversation or agent panels.
- Use observed execution states and explicit recoverable failures. A neat green status is not a
  legal-quality judgment, successful ingestion is not extraction fidelity, and a saved finding is
  not an applied edit.
- Preserve access eviction, uncertain-mutation identity, focus restoration and mobile controls when
  changing the shell. An attractive stale cached document would be a regression.

### Dependency order and parallel boundaries

| Stream                | Concrete next result                                                                                           | Dependency and integration rule                                                                               |
| --------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Workspace foundation  | Matter home, persistent section navigation, direct object routes and return-to-work.                           | Reuse current reads and authorization. No migration is needed merely to reorganize the shell.                 |
| Professional output   | Source-bound proposals, human decisions, candidate DOCX, preservation verification and download.               | Depends on real artifact/proposal contracts; never introduce a generic editor before preservation gates.      |
| Independent operation | Reproducible clean-host install, configured identity, worker/storage health, backup/restore and upgrade proof. | Share documented configuration contracts; keep hosted services optional adapters.                             |
| Platform expansion    | Many-document review, governed library, tasks, research and connectors.                                        | Add each after a concrete workflow identifies ownership, versioning, source policy and measurable acceptance. |

Parallel work should split at these boundaries. One contributor can own the route/shell, another a
pure proposal/artifact contract, and another install/restore acceptance; a single integration owner
coordinates shared contracts, generated schemas and the final browser flow. Separate feature
branches and dependency-ordered draft PRs make this concurrency reviewable. Do not let parallel
agents independently invent competing definitions of matter, artifact, task, agent or capability.

### Acceptance for the first workspace slice

An existing user can open a matter home, see only authorized real work, continue a source or saved
review, switch sections and matters, and return through browser history without losing location or
disclosing another matter. Empty and failed loads explain the local state without fabricated
content. Narrow screens preserve the same information hierarchy and keyboard behavior. Existing
source evidence, assessment, fidelity and export workflows continue to work under built CSP, Vite
and forwarded localhost browser tests. The roadmap names the remaining destinations without
presenting them as implemented features in the application.

The legal operating-system ambition is therefore compatible with starting the next implementation at
the workspace level. Its credibility depends on shared real objects and continuity across work, with
installation and firm controls treated as product capabilities. The sidebar expresses that system;
it cannot substitute for it.
