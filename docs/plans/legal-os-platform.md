# Legal workspace platform plan

Planning baseline: **28 October 2026**, inspected implementation
`0e4450278d73f8690858f0414275b7cc3152e2ba`. This is a proposed delivery sequence, not a claim that
the capabilities below are implemented. The existing [roadmap](../roadmap.md),
[domain and authorization contract](../architecture/domain-and-authorization.md),
[deployment gates](../architecture/deployment.md) and accepted ADRs remain authoritative. New
boundary decisions need their own ADR and implementation evidence.

## Delivery update

The 3 November [matter knowledge plan](matter-knowledge.md) follows the verified Ace workspace head
`318f2b8` in draft #54 and source-bound Assistant/notes in draft #53. It proposes content search,
exact evidence capture and explicit human evidence-backed notes, with PDF comparison in parallel.
The [new research](../research/matter-knowledge-2026-11-03.md) distinguishes these gaps from
existing table, Library and Assistant capabilities. This is a planning continuation, not implemented
search or a change to the dependency stack, model context, export or firm-acceptance gates below.

The [criteria Library continuation](criteria-library.md) implements authorized matter discovery and
exact inspection in draft #42 at `703bceaf12c10305cd859faedbad2134df88f376`. Its next slice adds
[governed firm publication and exact adoption](../decisions/0054-governed-firm-criteria-and-exact-adoption.md)
with explicit publisher policy, source-free immutable versions and preserved matter snapshots.
[Schema-14 upgrade/recovery](../decisions/0056-schema14-packaged-upgrades.md) has its own evidence.
The deterministic published-criteria/document-to-table workflow is implemented on the continuation
from draft #44 under [ADR 0057](../decisions/0057-published-criteria-review-table-workflow.md);
complete topic-head verification belongs to its PR. The
[repository consolidation](repository-consolidation.md) joins the independent DOCX diagnostics work
and preserves historical prerequisite ancestry. The
[evidence-backed table-cell assistance backend](table-assistance.md) is implemented on the current
main branch under ADR 0058. The continuation adds its cell inspector and exact human save under
[ADR 0059](../decisions/0059-table-assistance-human-save.md); bounded selected-cell batches follow
after complete acceptance. These can advance while real pilot and native Word gates remain pending.
The initial inventory below is planning history.

The first workspace slice is implemented in draft PR #19, implementation
`9f38f4d7cfe9eb80f222f40fe586451798220756`. The [workspace guide](../workspace.md) describes its
actual behavior; [delivery evidence](README.md#platform-workspace-w1) records validation. The
separate draft PR #18 implements the bounded read-only self-host preflight on a parallel branch.
Neither draft completes the broader platform or supported-installation acceptance gate. The baseline
inventory below remains historical.

Draft PR #21 adds [source-bound edit proposals](../edit-proposals.md): a finding entry, review-wide
proposal tab, exact immutable source targets, replacement history and version-bound human decisions.
Document application/export remains behind the existing engine gates. Parser isolation is reviewed
separately in draft PR #20, stacked on #18; it is not included transitively in the workspace branch.
Earlier GitHub Actions attempts were blocked by the account billing/spending restriction; local
acceptance does not establish Ubuntu CI success.

The separate [compiled-engine mapping experiment](../docx-live-session-proof-delivery.md), based on
draft #23, verifies exact same-session paths for plain main-story paragraphs, including repeated
table-cell targets. It does not add a product editor, saved candidate or export action. It keeps the
published-runtime no-go unchanged and leaves package/formatting/tracking and Word acceptance gates
open. Installation readiness continues on the independent self-host branch; these tracks do not
silently change one another's dependency bases. Current PR checks are authoritative for Actions
status: later jobs have started after the earlier billing refusal, but local evidence is not CI
acceptance.

The 31 October native release continuation follows
[ADR 0047](../decisions/0047-native-release-recovery.md). It selectively adapts the historical
self-host prerequisites to the full schema-13 product, covers every supported parser consumer and
adds an allowlisted native runtime plus actual artifact startup/restart and restore/upgrade
rehearsals. The [delivery record](../native-release-delivery.md) distinguishes this native proof
from container, clean-host, real firm identity and operational recovery/key-custody acceptance. The
historical branch statements above retain their original scope; this continuation is the deliberate
source union they required.

## Product shape

The 29 October continuation adds [personal Tasks and My work](../tasks.md) under
[ADR 0045](../decisions/0045-personal-matter-tasks.md), based on
[updated primary-source research](../research/legal-os-continuation-2026-10-29.md). This supplies
saved human work across matters without introducing team roles or agent delegation. The 31 October
continuation implements bounded multi-document review tables and reusable criteria under
[ADR 0046](../decisions/0046-manual-review-tables.md) with complete local acceptance on its own
topic; [delivery evidence](../manual-review-tables-delivery.md) preserves measured scope and
remaining gates. See the [working table guide](../review-tables.md). Introduce governed library
reuse and composable agents after those real workflows establish their requirements. The native
release continuation reconciles the self-host prerequisites with the current schema, worker and all
supported parser consumers; independent-installation acceptance remains pending. The document lane
remains blocked on broader DOCX failures and native macOS Word acceptance; tasks do not approve or
export candidates. The inventory below retains its historical baseline.

Build one legal workspace with a durable place for work, explicit sources, inspectable execution and
professional outputs. A lawyer should be able to return to a matter, understand what is available,
continue a task, inspect the evidence behind a result and deliver a reviewed artifact. Self-hosted
operation, source restrictions and data export are part of that workflow.

Use the current [Harvey/Legora comparison](../research/legal-workspaces-2026-10.md) and
[operating-system structure research](../research/legal-os-workspaces-2026-10.md) for concrete
public product observations and their stated limits. Legora's separation of global resources from
project-scoped working surfaces and Harvey's matter resource grouping are useful product patterns.
Our application should implement those relationships in an original interface using our established
design system. A product screenshot does not establish latency, accessibility, recovery or
authorization behavior. A matching sidebar does not implement its underlying capabilities.

Keep two levels of navigation:

| Level          | Near-term working destinations                                                                | Later destinations, released with real behavior      |
| -------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Firm workspace | Matters; My work; account and installation identity                                           | Library; Legal research; Connections; Administration |
| Current matter | Overview; Files; Reviews (cases, tables and criteria); Tasks                                  | Documents; Activity; matter context                  |
| Focused work   | Source reader and evidence; fidelity comparison; review, assessment and table cell inspection | Draft editor; agent run inspector                    |

The current `Matter` is the place for legal work and its confidentiality boundary. Keep **Matters**
as its product/domain name for now. Do not rename its identities to Projects or Spaces for visual
similarity. Introduce a distinct `Project` only after a real requirement needs a separate lifecycle,
membership policy or multiple projects within a matter. A client-facing collaboration room would
also require its own publication boundary; it is not a more permissive alias for a matter.

Do not ship empty Agents, Editor, Library or Connections destinations. The architecture can name
their future responsibilities without presenting unavailable actions to lawyers. A capability
appears in navigation when its stored data, authorized operations, recovery and useful completion
path work. Installation administrators can see accurate configuration state independently of an
end-user feature being ready.

## What already exists

| Area                  | Implemented at the planning baseline                                                                                                                 | Material remaining work                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Identity and matter   | Configurable OIDC; persisted sessions; firm/principal/matter records; current matter/source access checks                                            | Supported firm provisioning and administration; real-tenant acceptance; richer matter lifecycle          |
| Files and evidence    | DOCX/text ingestion; immutable original/extraction versions; durable worker; exact UTF-8 evidence; original preview and scoped fidelity observations | PDF/OCR; blob adapter; source collections; external repositories; editing projection                     |
| Review                | Bounded source-bound review cases; authored findings; immutable decisions; optional configured model assessment and human promotion                  | Replacement proposals; assignments; review tables; reviewed document delivery                            |
| Execution             | Ingestion jobs and a specific fenced assessment workflow with manifests, receipts and recovery                                                       | General user task model; scheduled work; multiple tool workflows; run monitoring across workspaces       |
| Evaluation            | Private original reproduction, fidelity collection, exact offline admission and version-bound review packets/scorecards                              | Actual permissioned cases, qualified participation, approved account controls and legal acceptance       |
| Browser               | Sources/Reviews within a selected matter; focused evidence and assessment/fidelity workspaces; browser CI                                            | Firm landing page, matter overview, coherent global/local navigation and resource addressing             |
| Independent operation | Local developer lifecycle; Linux/PostgreSQL/Python composition; constrained application SQL role; Apache-2.0 original code                           | Supported install/upgrade/restore; deployment artifacts; operational diagnostics; support/version policy |

The optional model path is disabled by default. Existing tests establish bounded engineering
behavior with synthetic inputs; they do not establish general legal quality or working Microsoft,
DMS, Word, mobile or native desktop integrations. Offline evaluation cases remain separate from
production manual `ReviewCase` records.

## Platform object model

The following table distinguishes existing meanings from future records. It is a semantic map, not a
proposal to put every entity into a shared package or generic database table.

| Object                     | Meaning and ownership                                                                         | Identity/version rules and access                                                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Firm                       | Existing administrative ownership scope; Identity/Policy                                      | Authenticated identity mapping never grants matter or source access by itself                                                                                 |
| Matter                     | Existing legal work container; Matters/Policy                                                 | Stable UUID; membership and information barriers remain authoritative; references/titles are attributes                                                       |
| Project                    | Deferred optional subordinate work container                                                  | Add only with an independent lifecycle/access requirement; preserve the parent matter and inherited restrictions                                              |
| Source reference           | Future connector identity plus current local input provenance; Documents/Connections boundary | Provider/tenant/repository/object/version, not filename or URL; source authority and freshness accompany retrieval                                            |
| Document version           | Existing immutable original binary; Documents                                                 | Distinct immutable ID/hash; a new import or edited binary is a new version; never overwrite the original                                                      |
| Extraction version         | Existing identified text/warnings; Documents                                                  | Original input ID/hash, parser/configuration and text hash; extracted-text evidence coordinates do not become OOXML edit coordinates                          |
| Source span                | Existing exact historical evidence; Evidence                                                  | Immutable document/extraction IDs, half-open UTF-8 byte range, literal quote and digests; resolves its historical version                                     |
| Review case                | Existing bounded review workspace; Reviews                                                    | Frozen input set plus advancing review revision; complete input lineage controls all findings and assessments                                                 |
| Artifact/version           | Future professional work product; Work product                                                | Stable artifact identity, immutable versions/hashes, provenance/input versions and source dependencies; a review finding is not automatically a DOCX artifact |
| Proposal/decision/approval | Existing findings/decisions, then proposed edits and exact effect approvals; Work product     | Separate authored suggestion, human review, application approval and artifact approval; content/action changes invalidate the applicable approval             |
| Task                       | Future user-facing unit of work; Tasks                                                        | Human or delegated subject, scope, owner, explicit state and optional due date; references existing work rather than owning another copy of it                |
| Run/attempt                | Existing specialized execution records; Execution                                             | A task may cause several runs; one run may have several attempts; leases/fences, input versions, receipts and uncertain outcomes remain distinct              |
| Library item/version       | Future reusable firm knowledge; Library                                                       | Versioned playbook/template/instructions with owner, scope, provenance and publication; importing an item does not grant access to restricted examples        |
| Connection                 | Future provider capability and credential reference; Connections                              | Firm/provider/tenant plus declared capabilities and access mode; secrets stay server-side and local policy remains authoritative                              |

Use explicit typed resource references in concrete consumers. Add a common discriminated reference
only when two real consumers need the same wire contract; do not invent an entity-attribute-value
registry or universal artifact superclass in anticipation of every future tool. A later work index
can project existing entities without taking ownership of them.

Matter context should initially be an inspectable set of exact resource references and authored
instructions. Context selection is not permission, automatic processing consent or permanent model
memory. Keep mutable current selections separate from the frozen inputs of an execution. A future
context change creates a different run manifest; it must not rewrite historical inputs.

## First implementation slice

**Deliver a real firm landing page and matter home over the persisted work already implemented.**
This addresses the current experience of entering directly into a source/review tool while keeping
the professional document workflow moving in the following PRs. It does not require a second project
registry, a generic agent framework or new infrastructure services.

1. Add an addressable Matters home. Show only authorized matters, reference, jurisdiction and
   existing creation metadata. Keep working create/filter/open behavior. Distinguish an empty firm,
   no filter matches, denied access, loading and transport failure.
2. Add an addressable matter Overview alongside Files and Reviews. Give the matter a stable header,
   clear return to all matters and direct continuation into real source/review records. Present
   current ingestion work with actual observed states. Existing Sources can be labelled Files in
   navigation while the reader still identifies originals, extraction and evidence precisely.
3. Display source/review summaries from existing authorized application reads. If a combined read is
   needed, publish one bounded matter-home projection with an explicit schema. It must apply the
   same full source restrictions as each resource's existing read. Counts refer only to disclosed
   rows and must describe any result cap; do not count inaccessible objects.
4. Keep work creation concrete: upload a supported file or create an existing review. Link each
   action to its real form. Do not add a general composer that accepts instructions without a
   configured execution path.
5. Make navigation URL state explicit, including browser back/forward, reload and direct links.
   Preserve existing `?matter=<id>` and `?matter=<id>&view=reviews` semantics or document a tested
   compatibility mapping. Unknown or inaccessible resources get a neutral unavailable state; do not
   silently substitute an unrelated matter for an explicit denied deep link.
6. Preserve context in focused work, including the matter identity, selected file/review and return
   path. Existing hidden `Activity` sections still require reauthorization before redisclosure.
   Navigation must not expose retained DOM or stale responses after switching matters or signing
   out.

There is no need to invent mutable business data solely to make this PR appear larger. Creating
matters, uploading sources and recording reviews already produce real persistent work. A home is a
read projection and continuation surface for that data. New persistent tasks, context instructions
or pinned resources should be separate coherent changes with their own permissions and revision
rules.

Acceptance for this slice:

- A fresh authenticated workspace creates a matter, uploads an owned file, records a review and
  continues each from the home after reload/API restart.
- Direct links and browser back/forward reproduce the intended workspace; old links remain useful.
- No cross-firm, cross-matter or restricted-source title, filename, review metadata or count leaks.
  Revocation while the home is open hides affected content before redisclosure.
- Delayed responses cannot populate a different matter, restore signed-out data or overwrite a new
  navigation selection. Partial loading/failure states do not falsely report zero objects.
- Keyboard access, focus restoration and mobile navigation remain useful at desktop/tablet/phone
  widths. Built CSP, Vite and forwarded localhost paths all work with retries disabled.
- No new cloud account, provider key or new service is needed to use the manual workflow.

## Dependency-ordered delivery

Each row is a reviewable intent, not an estimate or instruction to implement every row together.
Keep coupled contracts, migrations, generated schemas and consumers in the same PR. Parallel work
uses disjoint paths until contracts are agreed; integrate in dependency order.

| Order | PR intent and prerequisite                                                     | Observable exit                                                                                                                                                          |
| ----- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | Workspace navigation and matter home; current production baseline              | Existing persisted files/reviews are easy to discover and continue; exact source restrictions and navigation recovery pass                                               |
| 2     | Source-bound replacement proposals; existing review/evidence contracts         | Author, revise, inspect and decide an unapproved proposal against an exact source version; stale revision and revoked-source operations fail                             |
| 3     | Candidate-producing DOCX adapter; independent document preservation proof      | Exact structural mapping and package-delta validation pass; candidate bytes, manifest and receipts persist with fencing and idempotency; original remains intact         |
| 4     | Exact candidate approval and reviewed download; 2–3 plus applicable Word gates | Approval binds actual candidate hash/action; current authority is rechecked at download; no false general editor/fidelity claim                                          |
| 5     | Matter tasks and My work; useful proposals/reviews already exist               | Assign a task referencing real work, continue after restart, record transitions and filter an authorized owner queue; tasks do not duplicate execution state             |
| 6     | Governed library versions; repeated concrete playbook/template use             | Publish and reuse a controlled exact version with provenance, scope and immutable run binding; source restrictions survive reuse                                         |
| 7     | Tabular review; shared criteria, exact evidence and run infrastructure         | Real bounded document rows/typed columns, per-cell progress and inspected evidence; independent cell decisions and export preserve versions and restrictions             |
| 8     | Composable workflows/agents; at least two functioning workflows                | A saved versioned plan composes owned actions, pauses for a concrete approval and resumes after restart; consequential tool restrictions remain enforced outside prompts |
| 9     | Rights-cleared research-to-memo; acquired source rights and update process     | Explicit jurisdiction, authority/effective dates, proposition citations and qualified local assessment; professional memo version becomes first-class work product       |
| 10    | Collaboration and controlled external spaces; artifact/task access model       | Comments/assignments and publication preview respect full source lineage; guests see only explicitly published permissible versions                                      |

Rows 5–9 need not be globally serial. For example, a bounded table can proceed after the assessment
and artifact contracts it actually needs, while legal-source rights are being acquired. Do not make
future research depend on an unrelated UI task merely because it appears later in this table.
Parallelism follows shared contracts and available independent reviewers, rather than a mandate to
start many feature branches at once.

## Independent parallel lanes

| Lane                  | Initially disjoint ownership                                                                        | Merge/release gate                                                                                                                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workspace             | `apps/web` navigation/home and browser scenarios; a bounded home wire/API addition only if required | Preserve existing workflow and disclosure invariants; actual diff and fresh visual review                                                                                           |
| Document proof        | Excluded `experiments/document-engines` and measured reports                                        | Existing [document gates](document-editing-gates.md), including exact target validation, preserved history/settings and refusal cases; no product dependency adoption by experiment |
| Installation          | Release/container composition, operator documentation and isolated installation checks              | Clean host, external OIDC configuration, restart, previous-version upgrade and consistent database/original restore; no mandatory hosted account                                    |
| Integration discovery | Capability matrices, test-tenant entitlement and narrow adapter contracts                           | Approved user-scoped environment; versioned browse/fetch first, then independently approved save-back/revocation/unknown-outcome proof                                              |
| Legal acceptance      | Permissioned private cases, qualified reference/review protocol and controlled account evidence     | Actual participation and fixed acceptance criteria; no provider calls or client material added to CI                                                                                |

Within one shared checkout, assign exclusive file ownership before editing. One integrator owns
contract generation, migrations, lockfiles, shared styles, builds and commits. A reviewer must
review the actual final staged diff independently of the author's implementation. Shared-memory
agent parallelism is not a substitute for branch isolation or interface agreement. Use linked
worktrees for longer independent features when they cannot avoid common file ownership.

## Self-host architecture and repository rules

Preserve the [modular monolith](../decisions/0001-modular-monolith.md): one backend package with
owned business modules, separately composed API/ingestion/optional assessment workers, PostgreSQL,
and bounded document processing. Frameworks and vendor SDKs stay in adapters. A hosted gateway,
workflow engine or control plane must never become a prerequisite for the open installation.

Keep the deployment small until measured workload justifies more. An initial single-host supported
installation should not require Kubernetes, a vector database, a message broker or a separate
service per sidebar entry. Add independent process boundaries for trust/resource isolation and
separate scaling only when its operational benefit is demonstrated.

The near-term installation proof must include a production configuration distinct from the local
developer identity shortcut: externally configurable origin/proxy handling, firm OIDC, durable
secrets outside Git, constrained application identities, worker startup/readiness, backup and
restore, explicit migrations and clear processing destinations. Existing database-backed originals
are an interim bounded adapter; move to a local/S3-compatible blob port in a separately tested
change, preserving content identities and retention semantics. Do not claim external blob storage
works before its adapter and restore proofs exist.

Keep the current repository ownership layout:

- `apps/web/src`: real user working surfaces and transport decoding; extract local components as
  their responsibility becomes clear, rather than concentrating all new surfaces in `App.tsx`.
- `apps/server/src/modules`: pure owned policy/domain behavior; no HTTP/database/model SDK imports.
- `apps/server/src/application`: authorized operations and ports used by every interface/worker.
- `apps/server/src/infrastructure`: PostgreSQL, HTTP, binary/connector/provider adapters and
  composition. Module ports own access to their state.
- `apps/server/src/transport`: HTTP adapters over the same authorized application operations.
- `packages/contracts`: actual shared versioned wire schemas and generated JSON Schema; no ORM
  models, fake plugin API or speculative common business kernel. Browser values use the CSP-safe
  `/browser` entry.
- `services/documents`: bounded extraction protocol; editing has a separate identified adapter and
  adoption gate.
- `experiments`: excluded proofs and acceptance tooling with explicit reproducibility and limits;
  production never imports an experimental runtime.
- `docs`: accepted decisions, architecture, plans, operator guidance and measured evidence kept
  distinct. Proposed platform objects are not presented as current API documentation.

Extract a package only when a second real consumer or runtime isolation makes it necessary. Prefer
small concrete public module operations to a new event bus, general workflow language, plugin
marketplace or universal repository abstraction. Extension registration begins with trusted
adapters; executable third-party extensions require a separate explicit trust boundary.

## Invariants that grow with the platform

1. **One authority model.** UI, Word bridge, scheduler and model tools invoke the same authorized
   actions. Service credentials never grant their subject extra source access.
2. **Lineage controls disclosure.** Derived titles, snippets, counts, notifications, indexes,
   artifact previews and exports inherit every contributing restriction. Matter membership alone is
   insufficient. Recheck on retrieval, processing, disclosure and commit.
3. **Exact identity survives transformations.** Originals, extractions, artifact versions, proposals
   and approvals remain distinct. Never translate evidence offsets into editing coordinates without
   proving an exact version-scoped structural mapping. Reject stale/ambiguous targets.
4. **User tasks and execution are separate.** A cancellation request, revoked source, failed
   attempt, finished run and human-reviewed task are different states. Progress shows observed
   events, not invented completion percentages.
5. **Capability is not permission.** Connection availability, legal-source subscription, readable
   source, approved processor and approved external write are separately checked facts.
6. **Consequential effects have receipts.** Local state/outbox transitions are atomic; remote
   outcomes may be unknown. Reconcile before repeating a possibly completed write; do not claim
   exactly-once external effects.
7. **Navigation is a disclosure boundary.** Evict on logout and access loss, abort obsolete reads,
   reject late responses and revalidate hidden/cached views before making them visible.
8. **Manual work remains complete.** Matter/file/evidence/review/proposal workflows remain useful
   without a model key. Optional agents improve a real workspace rather than replacing it with a
   mandatory chat surface.

## Review and release cadence

Work in coherent topic branches. Record the exact base while the current draft stack remains
unmerged; do not silently accumulate unrelated features into an earlier milestone. Keep planning and
product implementation reviewable, but keep wire/schema/database changes with all consumers they
require. Never auto-merge or force-push.

For each implementation: run focused invariant checks, then `pnpm check`. Persistence/HTTP/identity
changes require the isolated real-PostgreSQL integration suite; navigation/state/disclosure changes
require the isolated browser controller across built CSP, Vite and forwarded localhost. Keep retries
disabled and do not target the developer's live database. Inspect the final staged diff and obtain
independent implementation review; changed interfaces also need responsive/accessibility visual
review. Commit and publish an authorized private draft PR with an accurate scope and exact-head CI.

The first broader platform milestone is complete when a firm can independently install the product,
create a matter, ingest sources, conduct a useful review, continue a saved proposal and deliver the
specifically supported reviewed document with recoverable history and enforced source restrictions.
Further sidebar destinations are accepted through their own complete workflows. Public release,
deployment, real-account sends and legal acceptance retain their separate explicit gates.
