# Library discovery: product evidence and delivery sequence

Research checked **1 November 2026**. This note informs the
[criteria Library plan](../plans/criteria-library.md); implementation and verification status belong
to the actual topic PR head. It does not establish legal quality, a working vendor integration or
independent firm acceptance.

## Reusable knowledge needs a working consumer

The repository already has matter-local criteria versions and manual review tables. A lawyer can
save questions, use an exact version in multiple tables in the same matter, inspect evidence and
record human decisions. The next useful step is to make those resources discoverable across the
matters the lawyer can currently access. That can deliver a real firm-level Library surface before
introducing a new publication authority or copying knowledge between confidentiality boundaries.

This distinction matters: discovering a criteria set from another authorized matter is a read of
that matter's resource. Publishing it for the firm, or adopting it into a different matter, creates
new disclosure and provenance obligations. The first change should not imply those operations work.

## What the current product sources support

| Primary source                                                                         | Publicly documented behavior                                                                                                                                                                                                              | Implication for this workspace                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Legora: Tabular Review](https://legora.com/product/tabular-review)                    | Describes reusable templates shared across an organization, expandable cells with reasoning and source documents, reviewed status and cell locking.                                                                                       | Keep reusable review questions close to their actual table consumer. Continue to distinguish cell inspection, review decisions and locks.                                                                            |
| [Legora: Skills](https://legora.com/product/skills)                                    | Describes inspectable instructions, administrator-controlled sharing and matter permissions; examples distinguish personal, team and organizational resources.                                                                            | Show what a resource contains before use. Treat publication and scope as real permissions, rather than assuming that an attractive Library card authorizes reuse.                                                    |
| [Harvey: Library and History](https://help.harvey.ai/topics/library-and-history)       | The official index describes Library resources spanning workflows, prompts, review tables, playbooks, templates and examples.                                                                                                             | A common discovery surface can connect several useful resource types later. It does not justify empty type tabs today.                                                                                               |
| [Harvey: Library release notes](https://help.harvey.ai/release-notes/category/library) | The 28 October 2026 entry adds a Template tab for firm document templates applied to generated documents or presentations. Earlier entries describe centralized resources, filters, practice-area taxonomy and administrator bulk upload. | Prefer useful resource names, filtering and a clear location over an undifferentiated agent catalogue. Document templates need a working generation and fidelity contract, beyond storing reusable review questions. |
| [Harvey: Vault](https://www.harvey.ai/platform/vault)                                  | Describes curated knowledge bases containing precedents, templates and playbooks, with permissions controlling access.                                                                                                                    | Knowledge and source authority must remain connected when Library expands beyond authored questions. A collection is not automatically public to a firm.                                                             |

These are vendor descriptions of their own products. They do not establish the vendors' internal
version-binding, transaction, revocation, recovery, accessibility or legal-accuracy behavior. This
research did not sign into either product or conduct a comparative usability trial. Harvey's
detailed Library article redirected to authentication during this check; the accessible official
index and release notes support the narrower claims above. Search also returned a Vercel-hosted copy
of detailed help articles; that copy is not used as authoritative evidence here.

Harvey's recent template addition is evidence that Library can connect firm standards to final work
products. It does not resolve this repository's blocked broader DOCX and pending native Word gates.
Our criteria discovery should not acquire a document-template upload or application control until
its independent document workflow meets those gates.

## Interface implications

The useful common pattern is a global place to discover resources and a focused place to inspect and
use one. We should implement an original interface within the existing firm/matter navigation:
Library at firm level, the owning matter clearly named, exact criteria versions in an inspector, and
a direct route back to the existing matter workflow. Show the title, version and ownership context
before a lawyer chooses an action. Do not imitate vendor branding or infer behavior from a
screenshot.

For the first slice, explain that Library lists criteria from currently accessible matters. An empty
result should help the lawyer find the existing matter criteria workflow. It must not imply that the
installation contains a professionally validated playbook collection. A version selector should
identify the version actually inspected; it must not silently show the latest version when an exact
historical link was requested.

Permission loss and changed context need visible behavior, too. Clear previously displayed
source-derived content when current authority is lost. A delayed reply from one matter or version
must not populate another inspector. Counts, titles and search results are disclosures, not harmless
navigation metadata.

## Our architecture inference

The following choices are our proposed engineering response, not claims about competitor internals.
L1 is a read projection over the existing criteria owner, with current firm, matter and complete
source authorization before listing or inspection. It introduces no Library database aggregate,
publication state, mutation, model call, new service or schema migration. Schema 13 remains the
persistence boundary. The existing immutable criteria versions and source manifests remain
authoritative. Its list returns at most 100 currently authorized sets, ordered by latest-version
save time and set ID descending, and checks a 101st authorized set only to establish `hasMore`.
Browser search and matter filters apply to those loaded records. They are not whole-installation
search or pagination. Exact version links remain independently resolvable beyond the loaded page.

L2 introduces a different capability: governed publication and cross-matter adoption. It needs an
owned Library record, explicit publisher authority, exact immutable publication/adoption lineage,
withdrawal semantics and a tested migration. Begin with explicitly authored, source-free resources;
the server must refuse a purported promotion whose authoritative criteria dependencies contain a
source. Free-form provenance is an attestation, not proof that rights exist or that an author has
omitted no confidential influence. Restricted-source knowledge needs a separately specified live
authority contract; copying text cannot remove its restrictions.

L3 can then compose a small deterministic workflow from real authorized operations: select a
published criteria version, choose authorized matter documents, create a review table and open it
for human work. This is a concrete workflow sample, not a general autonomous-agent framework. The
current source/version/replay rules remain necessary even when a later model assists a step.

## Progress without a pilot firm

Library discovery, publication mechanics and deterministic workflow composition can be exercised
with original synthetic criteria and owned documents. They need no real firm tenant or inference
account. Keep jurisdiction labels distinct for England and Wales, Scotland, Northern Ireland and the
Republic of Ireland when such metadata is introduced. A label does not establish legal coverage,
currency or qualified review. Do not bundle commercial precedents, scrape a publisher's collection
or treat public readability as permission to redistribute content.

The document lane can run in parallel: classify and reproduce the existing broader DOCX failures,
then fix evidence-backed causes before seeking native Word observations. The current
[acceptance record](../docx-word-acceptance-delivery.md) reports blocked broader acceptance; a
Library release does not approve document export. The
[administrator pilot kit](../administrator-acceptance-delivery.md) similarly remains preparation for
actual firm identity, TLS, independent operation and recovery-custody acceptance. Those external
gates should stay explicit while product work continues.
