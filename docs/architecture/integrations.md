# Integration architecture

Status: intended contracts and release gates. Vendor names identify compatibility targets, not
implemented connectors or granted API access. Open-source adapter code does not confer
subscriptions, partner approval, API entitlement or rights to redistribute SDKs and content.

## Product boundary

The native browser workspace remains complete. Word, mail, document repositories and practice
systems are compatible working surfaces or connected systems of record. They use the same matter,
artifact and action contracts; no adapter creates a second legal application or independent
permission store.

Keep document ownership visible. A provider can remain authoritative for the original and its
versions while the platform owns a reviewed finding or draft. Editing a copy does not imply
successful provider save-back. Preserve source bytes and identity; distinguish a local draft, a
pending external operation and a confirmed provider version.

## Connector contract

An adapter declares each capability independently:

| Capability          | Required semantics                                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browse/search       | Supported scopes, user/application mode, pagination, query behavior and permission requirements. No inference that an empty result proves absence. |
| Fetch original/text | Exact provider version, media type, integrity metadata, source URL and representation limits. Extracted text is not original layout.               |
| Verify access       | Subject, object, action, policy/DLP context, verification time and freshness guarantees; explicitly return unknown when unverifiable.              |
| Versions/locks      | Stable provider IDs, version identity and applicable check-out/lock behavior.                                                                      |
| Save new/version    | Required profiling, conditional-write support, resulting identity/version and confirmed receipt.                                                   |
| Change detection    | Content and permission coverage, cursor reset behavior, ordering/duplicates and polling/subscription limits.                                       |
| Operations          | Retry classification, quotas, cancellation, idempotency/reconciliation and data-processing regions.                                                |

Use firm/provider/tenant/repository/object/version identity. Filenames and paths change. Bind calls
to the current run's actor and subject. Credentials remain behind a server-side broker; an extension
or model receives a scoped operation, not raw OAuth material.

A mutation has a durable local operation ID. Record prepared, submitted, confirmed, failed and
unknown outcomes distinctly. If a request may have succeeded before a timeout, reconcile before
retrying unless the provider guarantees idempotency. Notifications schedule reconciliation; they are
not a complete audit log. Never replace a source file silently after a concurrent change.

## Default priority for UK and Ireland

These are implementation priorities, not regional market-share claims.
[DWF's Microsoft case](https://www.microsoft.com/en/customers/story/22427-dwf-microsoft-365-copilot),
[William Fry's iManage/Outlook deployment](https://www.tigereyeconsulting.com/case-studies/william-fry-2/)
and
[Schofield Sweeney's NetDocuments deployment](https://www.netdocuments.com/customer-stories/schofield-sweeney-modernising-legal-services/)
demonstrate relevant named workflows. They do not establish population-wide adoption.

1. DOCX/PDF originals and exports; Microsoft identity; selected Outlook work; bounded
   SharePoint/OneDrive access; a Word bridge over common actions.
2. One approved iManage integration, with NetDocuments access discovery in parallel; Clio
   matter/contact mapping; Teams deep links/notifications; signing after the approval model works.
3. Additional repositories, LEAP/Actionstep, HighQ and optional hosted conversion services according
   to actual firm demand and access feasibility.

LEAP access discovery should start early because local relevance is not the same as an accessible
integration surface. Avoid making accounting or billing a replacement target merely to import matter
identity.

## Microsoft boundaries

### Word and DOCX

Own document versions, source anchors, proposed-edit operations and import/export acceptance.
Office.js is an optional surface inside Word, not the native editor or its canonical state owner.
Feature-check APIs per host and version. Microsoft documents desktop-only comparison APIs and
web-specific revision attribution behavior:
[tracked changes](https://learn.microsoft.com/en-us/office/dev/add-ins/word/manage-tracked-changes).

Prefer supported Word APIs for bounded edits; use OOXML where richer content requires it. Preserve
package relationships, numbering, comments, fields and tracked changes; HTML or extracted-text round
trips do not establish fidelity. See
[Microsoft's OOXML guidance](https://learn.microsoft.com/en-us/office/dev/add-ins/word/create-better-add-ins-for-word-with-office-open-xml).
Bind edits to version and expected text; do not blindly overwrite current content.

Embedding actual Word for the web is a separate WOPI/CSPP path requiring eligibility, terms,
validation and domain allowlisting. Arbitrary firm self-hosted domains cannot be assumed supported.
It must remain optional:
[CSPP process](https://learn.microsoft.com/en-us/microsoft-365/cloud-storage-partner-program/online/apply-for-cspp-program).

### Graph and Outlook

Prefer delegated user authority for interactive operations. Consent and resource grants are separate
for Selected permissions; delegated rights also intersect the user's access. Resource-level grants
can affect inheritance. Map every endpoint to its actual required permission:
[Selected permissions](https://learn.microsoft.com/en-us/graph/permissions-selected-overview).

Do not promise search merely because selected-resource retrieval works. Microsoft's
`driveItem.search` explicitly does not support the `Sites.Selected` application permission. Bounded
browse/import and search may need different APIs or grants:
[drive search](https://learn.microsoft.com/en-us/graph/api/driveitem-search?view=graph-rest-1.0).

Separate mail reading, draft mutation and sending. Background intake is a separately authorized
application mode. Scope unattended mailbox access carefully; narrower Exchange RBAC grants do not
cancel broader Entra grants. See
[Exchange application RBAC](https://learn.microsoft.com/en-us/exchange/permissions-exo/application-rbac).
Identity sign-in must not silently request document or mailbox authority.

Use
[delta reconciliation](https://learn.microsoft.com/en-us/graph/api/driveitem-delta?view=graph-rest-1.0)
for current-state synchronization; handle duplicate objects, missing properties and expired cursors.
It is not a full event ledger. Validate content and permission-change coverage separately.
[Upload sessions](https://learn.microsoft.com/graph/api/driveitem-createuploadsession) expose
version preconditions and conflict behavior; acceptance must include an external edit racing a save.

## Legal repository gates

**iManage:** commercial product integrations and customer custom apps have different access paths.
Its official guidance points product vendors to the technology partner process and customers to
registered applications/support documentation:
[integration guidance](https://imanage.com/resources/resource-center/blog/they-asked-we-answered-imanage-reddit-ama/).
A Control Center administrator registers/enables the app and controls its availability:
[registration](https://docs.imanage.com/cc-help/10.5.0/en-US/Adding_an_application_package.html).
Confirm supported deployment/API version, test access, event/permission coverage, profiling and
version/lock semantics before commitment. Registration alone does not prove a user can access a
particular document.

**NetDocuments:** its
[published service agreement](https://www.netdocuments.com/service-agreement-2025/) treats API
access as a requested entitlement and contains third-party/AI-use restrictions. Confirm applicable
customer and integration terms. Do not scrape interfaces or assume public documentation grants
production rights. Its
[ndConnect MCP preview](https://support.netdocuments.com/s/article/MCP-via-ndConnect) has approval,
licensing and supported-client constraints. The documented preview offers search, extracted text and
new-document saving, not a universal existing-document edit/version API. REST and MCP must advertise
their actual distinct capabilities.

Source ACLs, ethical walls and AI-specific DLP restrictions are not interchangeable. Test each
source's applicable controls. A source-side check does not automatically protect copies, embeddings
or shared outputs already inside the platform; carry lineage and enforce local disclosure policy
too.

**Clio:** start with matter/contact identity and document association, retaining the existing system
as authoritative for accounting.
[Private-app rules](https://docs.developers.clio.com/handbook/getting-started/building-private-apps/)
require an eligible paid account and user OAuth; private and public distribution have different
conditions. Confirm region, account tier and approved distribution.

**Signing and other services:**
[DocuSign developer accounts](https://ecom.docusign.com/plans-and-pricing/developer) are
non-production; production signing needs API entitlement and go-live. Preserve signed originals and
audit evidence.
[HighQ terms](https://legal.thomsonreuters.com/content/dam/ewp-m/documents/thomsonreuters/en/pdf/other/highq-pst.pdf)
impose licensed-user and third-party access conditions.
[Adobe's API FAQ](https://developer.adobe.com/document-services/faq/tech-support/) describes hosted
processing and deployment limitations; a local installation must declare any external conversion/OCR
path.

## Acceptance before a compatibility claim

- **DOCX spike:** representative permission-cleared legal documents in Word Windows/Mac/web; tracked
  edits, comments/replies, numbering, fields and rendered layout. No repair prompts or unrelated
  changes; unsupported features are explicit.
- **Graph spike:** two matters, three identities, resource grants and permission removal;
  move/delete/rename objects, expire cursors and interrupt/race saves. No unauthorized metadata; no
  stale overwrite; recovery creates no duplicates.
- **Legal DMS spike:** in a real approved test environment, search/fetch, edit and save a correctly
  profiled new version under distinct users. Exercise locks, revocation, throttling, token refresh
  and unknown write outcomes.
- **Conformance:** capability/permission matrix, installation and revocation instructions,
  region/egress inventory, secret handling and disconnect-retention behavior.

These gates are planned tests. Fakes enable deterministic local development; only authorized real
environments establish vendor behavior and production feasibility. Local fixtures must never appear
as a functioning vendor connection in the product.
