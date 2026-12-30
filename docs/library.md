# Library: firm knowledge and exact matter criteria

Open **Library** in workspace navigation. **Matter criteria** retains existing source-bound
discovery; **Firm criteria** holds independently authored publications for exact-version adoption.
Both use the confirmed compact list and version inspector and work without a model account.

## Publish firm criteria

An administrator must explicitly grant the local publisher capability. Login, identity-provider
groups and matter membership do not grant it. No publisher control appears for ordinary readers. The
[administrator upgrade guide](../ops/self-host/compose/upgrade.md#provision-a-publisher-explicitly)
covers private status inspection and revision-bound grant/revoke through the shipped operator. The
native identity operator uses the same `library-publisher-status` and `library-publisher`
subcommands and private JSON inputs. Never put administrator credentials or private inputs in Git.

In **Firm criteria**, choose **Publish criteria**. Author the title, instructions and typed
questions, record provenance and a permission statement, and attest to independent source-free
authorship. Publication makes the immutable version visible to the firm and available for matter
adoption. Do not include restricted matter information or material requiring contributing-source
restrictions. There is no promotion action from a matter set, source upload or private
published-draft area. The statements record the publisher's attestation; they do not verify rights
or legal quality.

**Publish new version** starts from the selected version and captures the current publication
revision. It appends a new immutable version; it cannot edit an earlier one or update matter copies.
An older version stays eligible for adoption until explicitly withdrawn. Each item supports up to 30
versions and 100 publication revisions. A concurrent change requires inspecting current history and
reopening the editor; the application never silently rebases a stale publication.

## Inspect and adopt an exact version

Choose a firm item to inspect its selected version, questions, instructions, provenance, permission
statement, SHA-256 and attributed publication history. Each selection has an exact copyable link.
Changing the latest publication never retargets an older link.

Choose **Destination matter**, then **Adopt version N**. The server rechecks the active principal,
firm, destination membership and that exact publication's current eligibility. Publishing authority
does not grant matter access, and ordinary authorized lawyers can adopt without publishing rights.

Adoption creates a new matter-local criteria set with its own identity/digest and an immutable typed
origin binding the exact firm item, version and digest. **Inspect matter copy** opens its local v1
and recorded Library origin; **Open matter reviews** continues to the existing manual table
workflow. Tables remain pinned to their chosen local criteria version and digest. Later local edits
preserve the original v1 and origin; their content may differ from that publication. Adopting again
as a new operation creates another independent set, rather than replacing an existing copy.

Search/state filters cover the loaded page of at most 100 firm items. Ordinary readers see items
with a published version; publishers also see withdrawn management entries. Exact links work beyond
that page. **Version identity and publication history** exposes immutable identities and events.

## Withdraw a version

A publisher can choose **Withdraw version N**, record a reason and confirm against the current
publication revision. New adoption, including replay after withdrawal, is then refused. If no
version remains published, ordinary catalog discovery omits the item. Exact firm history stays
readable and publishers retain management visibility.

Withdrawal does not recall or rewrite existing matter copies, tables, answers or human decisions.
Their local content, origin and digests survive. Rights/security recall and granular sharing are
separate capabilities; do not treat withdrawal as copy deletion or legal approval.

## Find existing matter criteria

**Matter criteria** searches titles and matter names and filters by source matter within the first
100 currently authorized sets. The screen identifies that bounded scope when more exist; exact links
work beyond it. Results show the latest saved version, question count and contributing source count.
Use **Criteria version** to inspect exact history and **Open source matter** to continue in Reviews.
Matter discovery itself does not publish or copy those criteria.

The complete source manifest controls access, including uncited dependencies. Losing matter or
source authority hides the entire affected set. Expand **Version identity and contributing sources**
for immutable source links and digests. An adopted set additionally exposes **Library origin**,
linking to the exact firm publication and distinguishing its digest from the local v1.

## Save recovery and access changes

Reads and writes check current authority. Refresh and returning to the tab hide prior content while
access is checked; delayed replies cannot restore another selection or signed-out content. An
ordinary focus check can restore an unsaved draft after the same publishing authority is confirmed.
Identity, selection and authority loss discard its local authoring scope.

An uncertain save retains its exact request in the current tab. **Retry saved request** reuses the
same operation; it does not create a new adoption/publication. Lost delivery, malformed successful
responses and focus/session rechecks cannot silently release that intent. Only the currently
authorized replay can confirm the stored result; a withdrawn version or revoked permission may
refuse replay even though its earlier effect remains in history. Inspect that history before
starting a different operation. Closing/reloading the tab can lose in-memory recovery context; this
is not a durable browser draft service.

Migration 14 and the [packaged upgrade guide](../ops/self-host/compose/upgrade.md) cover this
persisted change. [ADR 0054](decisions/0054-governed-firm-criteria-and-exact-adoption.md) records
the authority, wire and lineage boundaries. The [next Library plan](plans/criteria-library.md) now
delivers one deterministic review-table workflow; native Word, legal usefulness and actual firm
operation retain separate acceptance requirements.

## Create a review table from a publication

Inspect an exact published firm criteria version and choose **Create review table**. Select a
currently accessible destination matter, enter a table title and select 1–8 readable, ready document
versions. **Find documents** filters the loaded filenames; it is not complete matter search. At most
100 authorized documents appear, with an explicit notice when more exist.

Same-named files remain separate choices. Each row shows its saved date and immutable document
version identifier; **Exact document and extraction** exposes the original and extracted-text hashes
and extraction version. **Inspect criteria version** lets you recheck the questions before saving.
Selection binds these exact versions rather than finding replacements at submission.

Check the document × question summary and choose **Create table**. One transaction saves the new
matter-local criteria v1, Library origin, table, unanswered cells and both operation receipts. The
saved table opens in its matter's existing review workspace for manual answers and decisions. A
failure inside that transaction rolls back its complete set of writes. No model is invoked and no
answers are generated. Standalone **Adopt version** remains available when only a reusable local
criteria copy is needed.

Later publication, withdrawal and local criteria edits preserve the table's original input and
criteria bindings. The current source union still controls access to the entire table. Publishing
permission does not grant access to documents or matters.

If a response is lost or unverifiable, **Retry saved request** retains both operation identities and
the exact manifest. A withdrawal after an unconfirmed commit can refuse that retry even if a table
exists. **Check requested table** then opens the ordinary exact read; inspect it before starting
another request. An unavailable response does not establish that no table was created. This tab's
request/draft recovery is in memory and can be lost when the tab closes.

See [ADR 0057](decisions/0057-published-criteria-review-table-workflow.md) for transaction,
authority, receipt and compatibility decisions.
