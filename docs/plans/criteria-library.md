# Criteria Library: discovery, publication and useful workflows

Planning checkpoint: **1 November 2026**, following the administrator pilot kit in draft #41 and the
implemented [manual review tables](review-tables.md). L1 is implemented in draft #42 at
`703bceaf12c10305cd859faedbad2134df88f376`. L2 is implemented on its continuation, with
[ADR 0054](../decisions/0054-governed-firm-criteria-and-exact-adoption.md) and
[ADR 0056](../decisions/0056-schema14-packaged-upgrades.md); complete local/remote acceptance
belongs to the actual topic PR head. L3 is implemented on the continuation from `82dee286` under
[ADR 0057](../decisions/0057-published-criteria-review-table-workflow.md); its complete verification
belongs to the actual topic PR. See the
[dated primary-source research](../research/library-discovery-2026-11-01.md) and
[platform plan](legal-os-platform.md).

## L1: find and inspect existing criteria

A lawyer opens a firm-level Library, finds review criteria from matters they can currently access,
inspects an exact saved version and opens its owning matter to continue the existing review-table
workflow. The complete path works without a model account or a pilot firm.

This is a read-only discovery projection over matter-owned criteria. It does not publish a matter's
knowledge to the firm, adopt criteria into another matter, create a new governance role or expand a
source audience. The interface should say what the Library contains and identify each result's
owning matter. Offer only the functioning criteria resource type; add other types when they have a
stored, authorized completion path.

### Ownership and authority

Keep criteria versions inside the existing review-table owner. Reuse its public application and
repository boundaries for the global read; do not create a generic knowledge table or an empty
Library domain package for navigation alone. Additive closed wire reads must have generated schemas
and a compatibility decision. No database migration, new service, runtime dependency or model
transport is required; persistence stays at schema 13.

Authorize the active principal and firm, each owning matter and the criteria set's complete source
manifest before revealing a result. This includes title, instructions, questions, matter metadata,
history, list position and counts. Matter membership or creator attribution cannot replace source
authorization. Restriction loss on an uncited contributing source hides the entire affected criteria
set. Existing table authorization remains unchanged.

Return at most 100 authorized sets, ordered by the latest version's save time descending and then
set ID descending. Apply visibility before selecting the page; check a 101st authorized set only to
establish `hasMore`. Browser search matches titles and matter names within the loaded page, and the
matter filter narrows that same page. Do not expose hidden totals or imply these controls provide
complete firm search or pagination. Direct links must resolve a currently authorized exact criteria
version even when its set falls outside that page. Exact reads never fall back to a different or
latest version. Global Library URLs do not rewrite the stored current-matter selection.

### Browser behavior

Use the established firm navigation and a focused criteria inspector. Make the owning matter,
selected version, question types, instructions and provenance understandable before returning to the
existing matter workflow. Preserve exact version identities in links. Empty, loading, failure and
permission-loss states must be useful and distinct; a denied resource should not reveal its
existence through error details.

Keep keyboard navigation, narrow screens and built-server CSP behavior part of acceptance. Clear
source-derived state on authority loss or identity change, and prevent delayed replies from
repopulating a different selection. No Library action should suggest cross-matter reuse,
publication, legal approval or automated execution in this slice.

### L1 acceptance

- Discover criteria from two currently authorized matters and inspect immutable historical versions;
  return to their owning matters and create tables through the already supported workflow.
- Add a later criteria version and prove exact older links still show the requested content and
  digest. No new Library action changes either criteria or tables.
- Reject cross-firm and unauthorized matter/version identities. Revoke matter or contributing source
  access and prove that list, detail, count and exact-link paths fail closed.
- Exercise the constrained application SQL role, bounded lists, visible-page selection and exact
  reads independently of list membership. Verify the 100/101 boundary and deterministic order
  without exposing inaccessible counts. Preserve existing source restrictions and schema-13
  installation compatibility.
- Test reload, account/context changes, stale response eviction, permission loss, keyboard operation
  and responsive layouts through the isolated built-CSP, Vite and forwarded browser controller.
- Run the repository quality and integration gates; obtain independent review of the actual diff,
  inspect staged files and use a coherent draft PR with exact-head CI evidence.

## L2: governed publication and cross-matter adoption

The next complete outcome is different: an explicitly authorized firm knowledge publisher authors
and publishes a criteria version; a lawyer previews it and adopts that exact version into an
authorized matter; two matter tables retain their original criteria after a later publication.
Withdrawal stops new adoption without silently rewriting existing work. No model is necessary.

The initial published type remains review criteria. Harvey's
[28 October Library release note](https://help.harvey.ai/release-notes/category/library) describes
applying firm document templates to generated documents and presentations. A comparable document
template type is later work here: it needs exact binary versions, rights and source lineage, safe
application, preserved formatting and native acceptance. Do not add its tab or upload control while
the current document gates remain open.

Specify an owned Library item/version/publication boundary before implementation. Stable item
identity, immutable content versions and digests, attributed publication/withdrawal events and
revision-bound mutations must remain separate. Never infer publisher authority from OIDC claims,
successful login, ordinary matter membership or a display-name field. Provision and revoke the
explicit local capability through the administrator boundary; a management UI can follow when it has
a complete permission model.

Begin with independently authored, source-free firm criteria. Require an explicit provenance and
permission statement without presenting it as verified rights. If promotion from an existing matter
set is supported, inspect its authoritative manifest and refuse any contributing source; the client
cannot assert that a restricted set is source-free. Do not copy restricted instructions, examples,
attachments or source snippets into a broader audience. This deliberately leaves restricted-source
publication and granular sharing for a later live-authority design.

Adoption must bind the Library item ID, version and digest and create a new matter-local criteria
snapshot through the existing owner's authorized operation. Its local digest remains distinct from
the Library digest because local identities and digest namespaces differ. Preserve the immutable
origin alongside the snapshot; do not overload a free-text provenance note as the only lineage
record. Tables continue binding the exact local criteria version. Editing or republishing a Library
item cannot mutate existing criteria, tables, answers or review decisions.

Define current authority explicitly for every read, publish, adopt, withdraw and idempotent replay.
Recheck it at transaction commit, not merely when a dialog opens. Publication permission does not
grant matter or source access. Withdrawal must have documented effects: at minimum, stop new
discovery/adoption while preserving already recorded work and its exact origin. Rights/security
recall, restricted-source revocation and existing-copy quarantine need their own explicit policy;
withdrawal alone must not be advertised as recalling all copies.

L2 introduces persisted meaning in migration 14, with explicit least-privilege grants and
compatibility evidence. Include a populated schema-13-to-new-schema upgrade, encrypted
backup/recovery, restore, retained old tables and the new Library/adoption history in self-host
proofs. Do not treat the existing same-schema artifact switch as schema-transition acceptance.

### L2 acceptance before release

- Publish v1, preview it, adopt it into two authorized matters and create manual tables. Reopen
  after restart and restore with exact origins, local digests and histories intact.
- Publish v2 and withdraw v1; prove historical snapshots remain unchanged and fresh v1 adoption is
  refused according to the documented policy.
- Refuse unauthorized publication, source-bearing promotion, forged origins/digests, cross-firm
  adoption and stale/revoked authority, including exact replay and in-flight commit paths.
- Race competing publication, withdrawal and adoption; verify CAS behavior, exact idempotency,
  rollback and atomic state/history/receipt/outbox effects.
- Complete the actual migration and packaged self-host upgrade/restore checks alongside domain,
  HTTP, PostgreSQL and browser acceptance. Preserve the external legal/firm acceptance gates.

## L3: one deterministic workflow, then optional automation

Use the first two complete workflows to define a bounded, inspectable sample: select a published
criteria version, choose readable document versions in one matter, create a table and open it for
manual review. Persist exact inputs and explicit progress if the workflow introduces resumable
execution. Call authorized application operations rather than mutating another module's tables.
Failure or retry must preserve completed effects and their receipts without creating duplicate
tables. Do not begin with a universal agent builder, scheduler or tool registry.

Optional table population is a subsequent execution boundary. It must respect exact cell revisions,
human edits and locks, current processing permission, source authority and processor disclosure. An
automated suggestion cannot inherit a prior answer's human decision. Synthetic deterministic tests
prove protocol behavior; live account controls and qualified legal usefulness need separate
acceptance. Do not introduce provider sends as a prerequisite for manual Library use.

## Platform sequence while pilot acceptance remains pending

| Track                           | Next useful outcome                                                                       | Evidence needed before a broader claim                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Library L1                      | Discover and inspect currently authorized matter criteria.                                | Exact-version and revocation tests; complete browser path; exact-head CI.                                                                    |
| Library L2                      | Publish source-free firm criteria and adopt exact versions into matters.                  | Explicit publisher policy, immutable origins, withdrawal semantics and real migration/recovery proof.                                        |
| Workflow L3                     | Complete one repeatable table-creation workflow through owned commands.                   | Version-bound inputs, retry/recovery behavior and a useful human completion path.                                                            |
| Document lane, parallel         | Classify the measured broader DOCX failures and fix reproducible causes.                  | Corpus improvement without weakened validators; saved/reopened bytes and subsequent native macOS Word observations before approval/export.   |
| Research and connections, later | Rights-cleared legal sources and one functioning approved integration.                    | Distinct jurisdictions, provenance/use terms, current authorization and revocation; no placeholder navigation or unapproved provider access. |
| Firm pilot, when available      | Independently operate the packaged installation with actual IdP/TLS and recovery custody. | Real approved environment and independent observations; synthetic tooling cannot supply those facts.                                         |

Collaboration, drafting, research and general agent composition remain part of the full
[legal workspace plan](legal-os-platform.md). Sequence them around real work and ownership, rather
than implementing a sidebar catalogue first. Keep Apache-2.0 original code, third-party dependency
and content rights, customer-controlled operation and confidential-data acceptance distinct.

Use original synthetic examples while no pilot firm is available. A future jurisdiction filter must
distinguish England and Wales, Scotland, Northern Ireland and the Republic of Ireland; it does not
certify current legal coverage. Do not present criteria as professionally approved without actual
qualified review. Existing [document gates](document-editing-gates.md),
[private evaluation gates](../research/assessment-evaluation.md) and
[self-host gates](self-host-alpha.md) continue independently of Library delivery.
