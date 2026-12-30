# ADR 0054: Governed firm criteria and exact-version adoption

Date: 1 November 2026. Status: implemented boundary; complete topic-head verification belongs to the
implementation PR. Extends [ADR 0053](0053-authorized-criteria-library-discovery.md).

## Context

Read-only Library discovery exposes matter criteria only under their complete original authority. It
cannot make restricted knowledge reusable across matters. The next complete workflow needs a
separate firm publication, an explicit publishing capability and an immutable origin for each
matter-local adoption. It must work without a model account, hosted control plane or pilot firm.

The [research checkpoint](../research/governed-library-2026-11-01.md) supports reusable, inspectable
firm knowledge. Vendor descriptions do not establish their storage or permission implementation; the
decisions below are our own engineering choices.

## Ownership and authority

Keep concrete firm criteria behavior in the existing review-tables domain, with a dedicated
application interface and PostgreSQL adapter. Adoption calls the existing criteria owner's
transactional operation; no Library implementation writes an independent imitation of matter
criteria. Do not introduce a generic knowledge-resource registry, new service or dependency.

An active principal in an active firm may inspect that firm's source-free published criteria and
exact history. Only an explicitly provisioned local publisher may create new items, publish a
version or withdraw one. Login, OIDC claims, matter membership and authorship attribution cannot
grant this capability. The existing privileged identity operator exposes bounded publisher status
and revision-bound grant/revoke operations with append-only attributed audit. The application SQL
role cannot grant or edit that policy. Status inspection does not itself grant authority.

Every publish requires independently authored, source-free content, explicit provenance, a
permission statement and an authorship attestation. These record the publisher's statements; they do
not verify rights, confidentiality or legal quality. There is no promotion/copy action from a matter
set and no accepted source-document or attachment field. Reject unknown source claims, rather than
silently clearing dependencies to publish them.

## Immutable publication

Separate stable item identity, immutable content versions and attributed publication events.
Creating an item atomically publishes v1; publishing a later version atomically appends content and
its publication event. There are no persisted drafts or promised private authoring areas. Versions
are numbered 1–30; publication revisions are bounded at 100. Each operation carries a
principal-scoped operation identity and produces an immutable receipt and outbox event in the same
transaction.

Publishing a new version or withdrawing a version requires the expected item revision. Withdrawal
also binds the exact version and digest and records its reason. Competing changes cannot silently
replace each other. An existing version cannot be edited, republished or reassigned. A new
publication does not automatically withdraw an older one.

Ordinary catalog discovery chooses the highest currently published version of each item; items with
no published version disappear. Publishers retain management visibility of withdrawn items. The list
is bounded at 100 authorized items with a 101st sentinel; title/state filters cover that loaded
page. List reads validate one selected content body plus bounded identity/event projections, not all
historical content. Exact reads work outside the list and never select a fallback version.

Exact withdrawn history remains readable within the firm. Withdrawal stops new adoption, including
an idempotent replay request after withdrawal; it does not recall, quarantine or rewrite existing
matter copies. A future rights/security recall policy is separate work.

## Exact adoption

An adoption binds item ID, version and SHA-256, destination matter, new local criteria identity and
operation ID. Reauthorize the active firm/principal, current matter membership, existing local
resource authority where relevant and current publication state before any replay or mutation.
Publishing authority grants no matter access and is unnecessary for ordinary authorized adoption.

Create a new source-free matter-local v1 through the criteria owner. Preserve the published title,
instructions, questions and provenance exactly. The local digest is calculated in its own identity
namespace. An immutable typed adoption record binds both digests, both version identities, firm,
matter, authenticated adopter and time. A free-text provenance note cannot substitute for this
origin. Local criteria, origin, receipt and outbox effects commit atomically.

Later local criteria edits preserve the original v1 and origin; the UI must not describe a later
local version as identical to the publication. Tables keep binding their exact local criteria
version and digest. Neither a later publication nor withdrawal changes existing tables, cells or
human decisions. Reading an origin validates its relational coordinates and both immutable content
records, including exact authored fields and the source-free manifest. Historical origin reads do
not require the source publication still to be eligible for adoption.

Use the established current-policy locking functions, deterministic item/resource/operation locks
and transaction-scoped receipts. Policy revocation and withdrawal wait for a prior authorized commit
or cause the later action to refuse. Snapshot list races return a fixed unavailable result, without
partial disclosure. No application-side automatic transaction or HTTP mutation retry is introduced.
PostgreSQL row locks and HTTP method semantics alone do not supply application idempotency; the
stored operation identity and current-authority checks do.

## Wire and browser compatibility

Add closed named version-one firm criteria, publication, mutation, adoption and origin contracts.
Keep existing matter criteria/table wire shapes and digest meaning unchanged. New paths are
`/api/library/firm-criteria`, item `/versions` and `/withdraw`, matter `/criteria-adoptions` and
criteria-set `/library-origin`. A non-adopted authorized criteria set has a null origin; unavailable
resources receive the same neutral denial. There are no new production fixture controls.

Preserve legacy Library URLs and the confirmed list/inspector layout. Firm criteria use
`/?view=library&scope=firm&item=<uuid>&version=<number>`; matter criteria retain their existing
URLs. Ambiguous identities select no resource. Publish/revise/withdraw and adoption each expose
their actual saved state and exact history; no control implies professional approval.

Independent reads may run together, but their relations must validate before disclosure. Identity,
scope, Activity, focus and visibility changes invalidate disclosure callbacks and recheck current
authority. Same-context focus revalidation hides content until checked while retaining an exact
unconfirmed write intent. A late response cannot restore another selection or signed-out content.
Retain the exact operation after a lost, malformed or unverifiable success response; explicit retry
uses the same request. A known conflict requires inspection and a newly opened editor, never an
automatic rebase. In-memory draft/request recovery is not durable browser storage or a private draft
service; closing the tab can lose that local recovery context.

## Persistence and verification

Migration 14 adds explicit publisher policy/audit, firm items/versions/events/receipts and immutable
adoption origins. Foreign keys, immutable triggers and deferred constraints bind histories and
atomic effects. Extend least-privilege role grants/preflight explicitly. Earlier migration bytes and
existing records remain unchanged.

[ADR 0056](0056-schema14-packaged-upgrades.md) owns the actual schema-13-to-14 packaged upgrade,
retained recovery point and encrypted restore evidence. Preserve the historical schema-12-to-13
proof under its actual historical migrator. A constant change or same-schema image switch is not
schema-transition acceptance.

Require domain/contracts tests, real constrained-role PostgreSQL/HTTP authority and replay races,
rollback/integrity corruption controls, catalog boundaries, browser publication/adoption/withdrawal,
exact origin inspection, stale editor refusal, uncertain-save recovery, delayed identity eviction,
responsive/keyboard operation, and actual native/container/Compose recovery checks. Independent
review must inspect the actual diff and final CI must bind the committed head. Actual firm
operation, native Word, document approval/export and legal usefulness remain separate evidence
requirements.
