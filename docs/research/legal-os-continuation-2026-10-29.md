# Legal OS continuation: evidence, sequencing and installation boundaries

Research and repository inspection: **29 October 2026**. Product baseline inspected:
`820f1cdd44b3d623911d1342b445b89a7b33dd1d`, before the proposed Tasks implementation. The separate
readiness worktree was inspected at `7278c7f7533aa47b3f46663dcbd317ea1cfcede0`. These are different
dependency heads, not a combined release. This note supplements [PRODUCT](../../PRODUCT.md), the
[platform plan](../plans/legal-os-platform.md) and the earlier
[workspace comparison](legal-workspaces-2026-10.md). It records a delivery recommendation, not a
claim that the proposed capabilities are implemented.

## Decision

Advance **matter Tasks and a cross-matter My work queue** as the next coherent workspace slice.
Start with useful self-owned manual work and an optional immutable subject pointing to an existing
review under its full source restrictions. Follow with bounded review tables and reusable criteria;
introduce a governed Library when actual repeated use establishes what needs publication and reuse.
Keep professional document acceptance/delivery and independent installation as critical parallel
lanes. Neither is complete, and neither should be disguised by a broader navigation shell.

The alternative argued during research was to finish review-to-approved-document delivery first:
matter → source → finding → proposal → candidate → exact approval → reviewed download. That remains
the strongest demonstration of a complete professional document workflow. However, the current
document acceptance failures are sufficiently concrete that making every workspace improvement
depend on solving them would unnecessarily stall useful manual work. A persistent task queue can
organize and continue reviews that already work without claiming a working general editor or
approved contract output. This is a dependency-based change of sequence, not removal of the delivery
gate.

## What the evidence establishes

Three kinds of evidence remain separate throughout this note:

| Evidence                                                                        | What it can establish                                                                  | Limit                                                                                                                                   |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vendor product pages, release notes, API documentation and demonstration images | Published capability, documented contracts and the presented layout at a date          | Not contractual availability, actual tenant configuration, operational reliability, legal quality or independently measured performance |
| Stanford Law School's firsthand Legora exercises                                | Behavior observed in two fictional-material runs in the SLS account on 13 October 2026 | One account/day and a narrow packet; not an enterprise integration, throughput or Word interoperability trial                           |
| Our implementation and retained delivery evidence                               | The exact behavior and synthetic acceptance recorded for an identified repository head | Not production legal acceptance, the union of separate branches, or a supported installation                                            |

The [Stanford course](https://ailearninghub.law.stanford.edu/legora-at-sls/) identifies its
observation date, test materials and disagreements between runs. We read that firsthand account; we
did not run Legora in an authenticated tenant. Public screenshot links were available, but this
research session did not independently exercise the controls. The earlier repository research
separately inspected vendor-published visuals. Source availability and product pages can change;
cite the particular claim and observation date rather than treating a live URL as an immutable
record.

## Legora: useful structure and important distinctions

### Work has a home, while context belongs to a particular operation

Stanford observed a project containing Agent, Files and Artifacts; the user's personal space was
also a project. Home presented the project identity/privacy, a composer, capability chips, recent
files and private chat history. Its navigation rail was cropped, so it does not establish the full
global menu. The composer used separate context and skill conventions.
[Observed project surfaces](https://ailearninghub.law.stanford.edu/legora-at-sls/access-and-surfaces/).

Uploading placed files in both persistent project Files and the current composer context. Navigating
away cleared the chips while leaving Files intact; attaching from the project selected context
again. This supports a distinction between a matter corpus and the exact inputs to a request. The
same account's Files list did not distinguish a client-question memo from documents evidencing the
dispute. Our opportunity is to identify source role as well as source identity: client framing or
assertion, factual evidence, legal authority and firm instruction should remain intelligible to a
reviewer. An exact citation to an assertion does not turn it into proof.
[Observed context and Files](https://ailearninghub.law.stanford.edu/legora-at-sls/context-and-project-files/).

The older official aOS image recorded in
[our information-architecture research](legal-os-workspaces-2026-10.md) shows global Library, Legal
Sources, Database and Projects, with project-local Agent, Files, Tabular Review and Editor. The
newer SLS account exposes Artifacts. These are dated presentations, not a single proven current
taxonomy for all tenants. In particular, the visible Database label does not establish a clause-bank
or relational-database product. The aOS page's Context & Knowledge, Data & Integrations and Agentic
Harness are architectural marketing layers, not evidence that each must become a navigation
destination. [Official aOS](https://legora.com/product/aos).

### A deliverable needs an identity outside a transcript

After the four exercises, only Tabular Review had become a persistent Artifact. The chronology and
research answer remained in chats; Word changes were a Draft on an existing file. Artifact creation
offered Tabular Review, List and Editor page, but the latter two were not exercised. This is a
narrow observed persistence result, not proof that Legora cannot create other artifacts. For us, a
reusable deliverable should have a stable location, versions, source dependencies and review state,
so returning to it does not require reconstructing its generating conversation.
[Observed supervision and persistence](https://ailearninghub.law.stanford.edu/legora-at-sls/workflow-supervision/).

Tables provide a particularly clear unit of supervision. Stanford's grid had document rows, question
columns, cell evidence inspection, approve/flag/lock/edit controls and human activity. Review marks
record decisions, not verified correctness. Our table design should preserve the question/version,
source/version, generated or human-corrected value, evidence and decision at cell level;
regeneration must respect confirmed locked values.
[Observed table workflow](https://ailearninghub.law.stanford.edu/legora-at-sls/tabular-review/).

In both narrow Word-editing runs, the result remained an unsaved Draft with Save controls and
per-change Accept/Reject. The course did not save/export or test the document in native Word. A
related-clause inconsistency was mentioned in one run but not the other: per-edit review is distinct
from whole-document legal approval. This supports our proposal/candidate/approval separation without
relaxing any preservation gate.
[Observed editing gate](https://ailearninghub.law.stanford.edu/legora-at-sls/editing-with-a-review-gate/).

### Research coverage and reusable expertise need explicit scope

The observed research selector required a jurisdiction and exposed publisher-grouped collections; it
allowed up to two jurisdictions, attached scope to the chat, and required selection again in a new
chat. California was exercised, not UK or Irish law. Our matter jurisdiction and each research
operation's source scope must remain separate. England and Wales, Scotland, Northern Ireland and the
Republic of Ireland need distinct coverage, authority, effective-date and qualified acceptance work.
Country availability and collection counts do not prove completeness.
[Observed research scope](https://ailearninghub.law.stanford.edu/legora-at-sls/legal-research-scope/).

**Citation drift:** the current [Legal Research page](https://legora.com/product/legal-research)
markets Ontological Legal Research, precomputed propositions/relationships and authority weighting.
It no longer directly supports the older comparison's FromCounsel-specific account. That older
description needs dated supporting evidence before reuse. The current page's accuracy, scale and
coverage statements remain vendor claims; they establish no benchmark result for our product.

[Skills](https://legora.com/product/skills) markets inspectable instructions, controlled sharing,
matter permissions and use across the Agent, Word and Outlook.
[Workflows](https://legora.com/product/workflows) markets composition using documents, precedents
and tools. These support governed reuse as a product direction, but do not establish our required
immutable publication, recovery or approval semantics. Build reusable criteria after a real
table/review consumer exists, then promote useful repeated resources into a governed Library. Do not
create an empty catalog first.

There is **no evidence here of a separate Legora Time Review product**. The documented review tool
is Tabular Review. Time and billing is an integration category describing time capture, which does
not establish a separate review application.
[Integration categories and qualifications](https://legora.com/product/integrations).

## Harvey: orchestration adds a reason for Tasks, not a second matter identity

Harvey's 15 October Legal Work Orchestration announcement places phases, tasks, people and review
points alongside documents and agents, with templates described as early access at that time. Its 28
October release notes subsequently describe Space Templates. Those are dated vendor statements; we
did not test assignments, template execution or recovery in a tenant. They reinforce that legal work
needs an explicit next action and review point, beyond a set of chat tools.
[Orchestration announcement](https://www.harvey.ai/blog/legal-work-orchestration),
[current release notes](https://help.harvey.ai/release-notes).

The August Harvey II demonstration presents global navigation separately from local matter/Space
work. October release notes report further navigation changes. Keep the useful principle—a stable
place containing sources and resumable work—rather than copying labels or treating the August layout
as every current account's interface. Our existing Matter already owns the legal-work and
confidentiality boundary; adding a Space or Project alias would introduce ambiguity without a new
lifecycle requirement. [Harvey II](https://www.harvey.ai/blog/introducing-harvey-ii).

**API correction:** Harvey does publish public developer documentation. The
[developer index](https://developers.harvey.ai/llms.txt) lists completion, Vault, review-table,
history/audit and client-matter APIs. Public documentation is different from unrestricted API use:
[authentication](https://developers.harvey.ai/api-reference/authentication) documents bearer tokens,
underlying service-user identity and workspace/contract-specific permissions. Its
[MCP guide](https://developers.harvey.ai/guides/harvey_mcp) is marked Beta, describes individual
OAuth, per-user feature/access gates and stateless calls. Client-side context must span calls
explicitly. The [Client Matters API](https://developers.harvey.ai/guides/client_matters) manages
firm identifiers and billing attribution; it should not be equated with the Space collaboration
object. These contracts are extension references, not evidence for an independently operable Harvey
distribution.

## Integration priority: preserve authority through the round trip

Legora's 2 October iManage announcement claims a Cloud integration with linked matter folders/files,
metadata search, tracked edits and reviewed save-back as a new version/document under the user's
permissions. Its 14 October ecosystem announcement describes phased rollout; the current integration
FAQ says capabilities and availability vary. Harvey announced its Connector Library as generally
available on 21 October, including DMS write-back. These sources establish the competitive direction
and stated availability, not that every operation works in every tenant.
[Legora iManage](https://legora.com/blog/your-imanage-in-legora),
[Legora ecosystem](https://legora.com/newsroom/legora-launches-integration-ecosystem-spanning-the-enterprise-legal-stack),
[Harvey Connector Library](https://www.harvey.ai/blog/harvey-connector-library).

Recommended implementation order:

1. Validate real Microsoft tenant identity and a user-scoped SharePoint/OneDrive browse/fetch path
   in an approved test environment. Persist provider, tenant, repository, object and version
   identity with the local immutable source; show origin/freshness and recheck current source
   authority.
2. Investigate iManage Cloud entitlement and an approved test environment in parallel. Its official
   MCP material describes permission-bound auditable access, but does not by itself establish all
   browse, version and write capabilities. Select the adapter after verifying those operations.
   [iManage MCP](https://imanage.com/resources/resource-center/content-library/model-context-protocol-server/).
3. Add reviewed save-back only after exact candidate/output approval exists. Approval must identify
   bytes, destination and expected remote version; reconcile uncertain writes before retrying.
   Microsoft Graph documents conditional upload with `If-Match` and `412` on version conflict.
   Remote history depends on tenant configuration and does not retain all previous-version metadata,
   so it cannot replace our immutable provenance.
   [Graph uploads](https://learn.microsoft.com/en-us/graph/api/driveitem-createuploadsession?view=graph-rest-1.0),
   [Graph versions](https://learn.microsoft.com/en-us/graph/api/driveitem-list-versions?view=graph-rest-1.0).
4. Build Word/Outlook bridges over the same authorized application operations. Add NetDocuments,
   Clio/LEAP or VDR adapters when an actual pilot establishes the next demand and access route.

Capability configuration, a source subscription, user access, processing consent and approval for an
external write remain separate facts. A trusted narrow adapter is a better first extension boundary
than a speculative plugin marketplace or unrestricted tool registration.

## Open and independently operated reference lessons

| Reference                                                           | Primary-source evidence                                                                                                                                                                                                                                                      | Lesson and adoption limit                                                                                                                                                                                                                           |
| ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [OpenContracts](https://github.com/Open-Source-Legal/OpenContracts) | Describes self-hosted annotation/citation graphs, corpus agents, cell-reviewed extraction, API/MCP and swappable processing. Its current [LICENSE](https://github.com/Open-Source-Legal/OpenContracts/blob/main/LICENSE) is MIT.                                             | Inspectable source structure and human decisions are useful primitives. README demos do not establish legal quality or Word preservation; adoption needs a separate dependency/runtime assessment.                                                  |
| [Onyx](https://github.com/onyx-dot-app/onyx/blob/main/README.md)    | Describes indexed enterprise context and multiple client surfaces; Standard has indexing/worker services while Lite does not index documents. It distinguishes Community/Enterprise; the separate [FOSS repository](https://github.com/onyx-dot-app/onyx-foss) declares MIT. | Learn source freshness, connector status and permission-aware retrieval. Verify the exact edition/code for required controls rather than importing its full service stack or assuming all advertised enterprise features are permissively licensed. |
| [Docassemble](https://docassemble.org/)                             | Open guided interviews and document assembly using Python, YAML and Markdown.                                                                                                                                                                                                | Deterministic intake, validation and assembly remain useful without a model. Trusted versioned templates can be an extension mechanism without a general agent framework.                                                                           |

These are references, not replacements for the modular monolith. Our Apache-2.0 original code is a
starting point for independence; the actual distributed editor, runtime, OS packages, fonts, models,
fixtures and data rights still determine what can be shipped. Do not infer frontier performance from
an open repository, a source count or a vendor benchmark.

## Next coherent slice and dependency boundaries

The next slice should let a lawyer create a manual task in an authorized matter, set its own date
and status, optionally bind it to an exact existing review, find it in My work, and continue it
after reload/restart. Initial tasks are **self-owned**. Do not present assignment, team queues,
notifications, delegation or automatic agent execution before those behaviors exist.

The review subject is immutable once attached and uses the complete review input lineage, not just
the one source visible in a finding. Current authority applies to create, list, counts, subject
disclosure and transitions. An inaccessible subject cannot leak its title, snippets or existence
through a global queue. A task's manual status must not claim that an assessment succeeded, an edit
was applied or a candidate was approved. Keep user task state distinct from run/attempt state. The
implementation contract/ADR must settle exact status/date semantics and concurrency before shipping;
this research note does not invent a second competing wire contract.

Dependency order after that:

- **Tables and reusable criteria:** real bounded rows/typed columns, exact per-cell inputs/evidence,
  independent correction/decision, restart and regeneration behavior; criteria versions become a
  reusable resource through a working consumer.
- **Governed Library:** publish/version only the instructions, criteria or templates that actual
  repeated work needs; preserve provenance and contributing source restrictions on reuse.
- **Composable workflows:** at least two useful owned actions and explicit review/recovery/effect
  contracts before general composition. Research-to-memo additionally needs rights-cleared sources
  and qualified jurisdictional evaluation, independent of these UI milestones.

The professional delivery lane stays explicit. Current retained acceptance measured **12 prepared,
17 early refusals and 36 failed-closed outcomes across 65 selections**. The 36 causes remain
unclassified; they are not semantic refusals or accepted candidates. **Broader DOCX acceptance is
blocked and Mac Word has not run.** Packet preparation does not count as native acceptance. Existing
candidate comparisons and human observations do not approve or download an artifact.
[Acceptance delivery](../docx-word-acceptance-delivery.md),
[ADR 0044](../decisions/0044-docx-word-acceptance.md), [candidate worker](../candidate-worker.md),
[comparison evidence](../candidate-comparison-delivery.md).

A future review pack containing findings, decisions, proposed wording and exact evidence could be a
useful interim handoff. It must be a real versioned authorized export and clearly distinct from an
approved amended contract; this note does not claim that export exists. Continue classifying the
document failures, testing exact retained bytes in Mac Word and implementing the narrowly supported
approval/delivery path. Advancing manual Tasks does not make any of those release gates optional.

## Self-host audit: assembly must cover the whole product

The readiness stack at `7278c7f7533aa47b3f46663dcbd317ea1cfcede0` ends at **schema 8**; the
inspected product ends at **schema 11**, with Tasks planned as migration **12**. The separate
readiness work implements bounded liveness/database-role/schema probes and ingestion parser
isolation; its own documentation explicitly disclaims whole-installation acceptance. A compatible
database snapshot does not prove workers, every parser consumer, identity, restore or professional
output are ready. Pinned readiness evidence (historical source at `7278c7f753`), pinned parser
boundary (historical source at `7278c7f753`),
[current migration inventory](../../apps/server/src/infrastructure/postgres/migrate.ts).

In particular, **a mechanical branch union is insufficient**:

- The current API-side
  [proposal-binding adapter](../../apps/server/src/infrastructure/documents/proposal-binding.ts)
  directly spawns `services/documents/inspect_binding.py`. It has bounds and a minimal environment,
  and explicitly disclaims OS sandbox isolation. The filename is `inspect_binding.py`, not
  `proposal-binding.py`.
- The current
  [candidate-comparison adapter](../../apps/server/src/infrastructure/documents/candidate-comparison.ts)
  invokes [extractDocument](../../apps/server/src/infrastructure/documents/extractor.ts). At this
  product head that is the direct bounded Python subprocess. The isolated ingestion configuration
  does not automatically confine this API consumer. Carrying that path through a merge using a
  development parser profile would leave it outside the promised installation boundary.
- The candidate worker has a separate confined experimental runtime, private staged bundles,
  configuration pins and role requirements. It must be included in the actual runtime inventory,
  startup/privilege/health and restore story; an ingestion-only proof does not cover it.

A supported assembly therefore needs an explicit **union audit of all parser consumers, privileges,
schemas and candidate-worker composition**. Inventory ingestion, proposal inspection, candidate
comparison and candidate preparation/reopen/validation paths; give each an agreed isolated execution
boundary or refuse it in the supported profile. Preserve exact parser/configuration identities and
saved comparison semantics; never silently substitute a development fallback. Review the complete
migration history/checksums and the exact required/forbidden role privileges through schema 11 and
then 12, including new tables/functions and worker access. Updating only a maximum-version constant
does not establish readiness.

Build and accept the combined release artifact at an identified head: independently configurable
OIDC, private file-backed secrets, constrained identities, supervised workers, accurate dependency
health, source-revocation behavior, clean restart, explicit migrations, populated upgrade and
consistent original/evidence/candidate restore. Restore must prevent unreconciled external effects
from dispatching. Include runtime bundles, OS packages, license notices and support policy in the
actual artifact inventory. Clean-host installation, real-tenant identity, backup/restore and upgrade
remain acceptance work under the [self-host alpha plan](../plans/self-host-alpha.md) and
[deployment contract](../architecture/deployment.md). No cloud deployment, provider call, client
material or production database access is authorized by this research.

This note introduces no dependency, migration or executable behavior. No tests or commits were run
for this documentation-only synthesis. Existing delivery records retain their exact-head limits;
subsequent Tasks, document and assembly changes need their own actual-diff review and relevant
isolated acceptance.
