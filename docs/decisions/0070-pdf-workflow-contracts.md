# ADR 0070: Complete born-digital PDF workflows

Date: 5 November 2026. Status: **proposed contracts; implementation and dependency adoption gated**.
Baseline: merged PR #68, `c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f`, schema 23. ADRs 0068 and 0069
are reserved for separate interaction work. This record reserves 0070 only; it does not reserve
database migration numbers, add code/dependencies or claim a shipped PDF feature.

## Context

The full product objective remains a frontier, self-hostable legal OS with professional document
work and excellent interaction quality. The PDF milestone is:

**upload → original-page/canonical-text inspection → mixed content search → retrieved and
conversational assistance → page-cited saved/revised notes → exact recovery after restore**.

Intake/evidence may ship as one reviewed increment, but it does not complete this milestone.
Scans/OCR, PDF editing, password handling, signature validation and general reading-order fidelity
are outside this born-digital profile.

Research PR #56 at `e92b35be6b4e87f661ad790fd468469295df16c1` measured two fixed parsers on fifteen
owned fixtures, with thirty repeated payloads. Its report (historical source at `e92b35be6b`)
records pypdf plain's column-order failure, both parsers' table-order failure and pdfminer default's
rotated-text failure. Those observations are not a representative legal-fidelity score. The
experiment is not transitive product code and its broad mounts/installer environments are not a
release profile.

The [implementation plan](../plans/pdf-workflow.md) maps the following decisions to actual owners,
coherent increments and acceptance gates.

## Decisions

### 1. Preserve original, extraction and evidence identity

Keep [ADR 0004](0004-document-evidence-identity.md), DocumentVersion v1, ExtractionVersion v1 and
SourceSpan v1 unchanged. A source span still addresses one exact extraction's half-open UTF-8
interval. It never becomes a PDF binary offset, page coordinate or approximate text match.

Add a closed, separately versioned `PdfPageMap` sidecar with:

- Original/extraction IDs and hashes, PDF representation profile/configuration digest, page count,
  immutable map ID/digest, and exact parser identity.
- Physical 1-based page ordinals, each page's canonical start/end byte offsets, page-text digest,
  declared extraction state and bounded warning codes.
- Explicit join-policy identity. Printed PDF page labels, if later supported, remain separate
  untrusted display metadata and never replace physical ordinals.

Candidate canonicalization `pdf-exact-page-text-lf-v1` preserves each parser page string exactly and
joins pages with one LF, with no trailing separator. It performs no Unicode composition, trimming,
dehyphenation, header removal or reordering. Reject malformed Unicode, NUL and unsupported controls;
retain TAB/LF/CR/form-feed according to the frozen profile. Every accepted code point survives
byte-for-byte. A changed policy/parser/configuration creates a new extraction and map.

Map validation reconstructs all page intervals/digests against canonical UTF-8 bytes, validates
ordinal/order/count/boundaries, accounts for separator gaps and requires the final end to match the
text length. Empty pages have zero-length map intervals. A nonempty meaningful quote may cross
pages; derive its intersected pages/range. Separator-only text does not become PDF evidence. Page
mapping proves canonical location, not rendered fidelity or legal support.

Every admitted PDF extraction has exactly one immutable map for that representation version. The
backend independently validates untrusted parser output; internally consistent output alone does not
prove truthful extraction from the original.

### 2. Add explicit PDF-capable intake/read contracts

Create closed named v2 document/upload/ingestion envelopes and explicit v2 routes. Retain the
current 5 MiB product input bound; do not inherit the experiment's 8 MiB admission. Add fixed safe
PDF refusal/status codes to the new contract, never raw stderr or uploaded content.

Freeze the PDF profile's page/text/resource bounds and accepted structural features before upload is
enabled. Initial candidates retain the research's 128-page/2 MiB text ceilings and existing
CPU/memory/wall caps, subject to measured release acceptance. Reject encrypted input, including
empty-password encryption, malformed structure and unsupported form/XFA or other specifically
excluded semantics. Do not execute active content, recursively ingest attachments or accept
passwords.

A successfully parsed original with no extractable text remains inspectable with an immutable empty
or whitespace-only canonical representation/map and a `no-extractable-text` representation state. It
yields no meaningful evidence or model context; it is not labelled a scan or legally empty. Mixed
pages retain per-page limitations. Original persistence/ingestion completion is distinct from
text/index readiness. Staged failed/unsupported uploads retain their existing safe job outcome; do
not fabricate an extraction or page map for them.

Current persistence requires an initial extraction for a committed document. Pending/failed
originals instead live in retained intake jobs, whose reads are creator-only in addition to firm,
principal and matter checks. Preserve that authority: matter membership does not share unfinished
intake, and this decision grants no new read or publication capability. The new envelopes
distinguish committed originals from retained intake originals and expose each only through its
current owner.

### 3. Preserve legacy meaning without silently incomplete collections

Do not widen existing closed v1 MIME unions or append fields to old schemas. Existing individual
DOCX/TXT operations and historical frozen plans/results retain their meaning and replay identity.

For a new legacy collection/search/plan operation whose current readable collection contains
out-of-profile PDF sources, return a compatible existing error envelope with the explicit code
`SOURCE_PROFILE_UNSUPPORTED` and a message directing the caller to the newer mixed-source view. Do
not silently omit PDFs and present a complete collection/search answer. Apply this check after
current source authorization and before content/count disclosures; inaccessible PDFs must not leak
through its presence, error, counts or filenames.

Apply version-aware handling to document/ingestion lists, home projections and history where an old
closed envelope cannot represent a new item. The authorized retained-intake union below is part of
new collection coverage, not just ready document rows. Explicitly format-specific historical lists
retain their documented scope; they must not be presented as all-format completeness. Introduce the
new frontend list/search/plan/Assistant consumers and negotiated profile capability atomically with
feature admission. Unsupported old clients receive the safe existing error shape; a UI must not fall
back to an older filtered list after a new-profile failure. Historical exact-plan replay is separate
from a new collection operation. A user-selected DOCX/TXT-only operation labels that restriction.

### 4. Add a mixed-source, page-aware index and retrieval profile

The new supported corpus profile is `docx-txt-native-pdf-v1`. Begin with **all currently authorized
originals**: committed originals UNION retained intake originals visible under their existing
creator-only authority. Deduplicate a completed intake against its committed reserved
document-version identity and original hash; never count it twice. Authorize before counts,
status/error disclosure, pagination or ranking. This is not a list of everyone else's private
unfinished uploads.

Left-join genuine extractions, PDF maps and projection progress onto that original scope.
Pending/failed/encrypted/unsupported/image-only originals must remain explicit; an inner join to
ready extractions/index rows cannot define collection coverage. Use a new discriminated dependency
reference for committed versus original-only intake identities. An original-only reference binds its
intake/reserved original identity, original hash and authority kind, media type/size, outcome and
nullable representation; it is not a `ReviewInputDocument` with invented text/extraction hashes.
Freeze the exact original union, deduplication rule and coverage digest in new plans/status views.
Original-only references do not become model or saved-note dependencies under the initial policy.

Add rebuildable projection/passages storage keyed by profile plus exact source/extraction identity,
separate from the existing fixed-v1 tables. New search profile `pg-page-words-v1` reuses the current
PostgreSQL lexical/token policy. DOCX/TXT use the existing canonical passage planner. For PDFs, plan
passages independently within each page interval, retain global canonical offsets and verify
quotations/hashes against the complete genuine extraction. Do not overwrite v1 projections or treat
a renderer's text layer as canonical evidence.

New closed search envelopes retain exact hit bindings and add authoritative map/page-location
projections plus explicit corpus and coverage states. Search may show hits from represented sources
alongside disclosed incomplete coverage, but cannot claim a complete-matter negative result.
Progress/status remains available even if there are no hits. Retained intake outcomes stay visible
only to their authorized creator; no inaccessible original affects another user's counts/errors.

New retrieval profile `pg-ranked-page-terms-v1` uses new closed version-2 plan/envelope contracts.
Initially retain 500 scope originals, a 501st sentinel, 20 candidates, four whole passages and an 8
KiB passage budget. Freeze complete original/extraction/map scope, index/representation profile
versions, coverage, ordered candidates, supplied passages, page locations, query, budgets and
digests. Bind the sentinel and every considered source as disclosure dependencies, including uncited
inputs.

The initial **whole-collection dispatch policy is strict**: any authorized original that is pending,
failed, unsupported, entirely text-unavailable, missing a valid required map/projection or outside
the frozen cap makes the plan nondispatchable. At least one meaningful supplied passage is also
required. A blocked plan remains a truthful immutable historical plan; readiness changes require a
new plan. Failed/cancelled retained intake is not silently erased or automatically excluded to make
the collection ready.

This policy distinguishes complete retained-text/index representation from semantic reading-order
completeness. A ready text-bearing PDF may still contain empty/image-only pages, extraction warnings
or known ordering limitations; disclose these in preview/context and never label readiness as having
understood every visual page. Every physical page remains in the map. A wholly text-unavailable
original blocks whole-collection dispatch; no parser can infer legal emptiness from absent text.

Provide a usable, explicitly **selected-source v2** operation alongside whole-collection retrieval.
The user deliberately chooses one through four currently authorized, fully represented exact sources
within the existing selected-source budget, including PDFs with valid maps. Preview names those
sources and says that other matter/intake originals are outside this selected scope. A failed
retained upload does not block that genuinely selected operation. Never automatically convert a
blocked whole-collection request to selected scope or suggest that its answer covers the matter. The
proposed recovery UI offers creator-authorized resubmission through ordinary upload with a fresh
operation, retaining the original input/job provenance. No user-retry API exists at baseline or is
claimed here. Internal worker retries update job progress over immutable input; job outcomes are not
immutable evidence records. A generalized named exclusion operation or partial whole-collection
dispatch requires a separate contract decision before implementation; neither is silently introduced
here.

### 5. Version model/context admission, derive page citations independently

Add a new internal manifest version (next available version, provisionally 4) with a closed mode
discriminator for selected-source, retrieved and conversation subjects and explicit
`docx-txt-native-pdf-v1` bindings. Freeze distinct prompt/context policy identities for each mode.
Versions 1–3 reconstruct exactly as before; old plans/threads do not silently convert when PDFs
arrive.

Selected-source v2 supplies the complete canonical text of the one-to-four explicitly chosen, fully
represented sources within its declared budget, not complete visual PDF content. It freezes the
selected exact source/map set and declared scope in its own preview/admission, never an inferred
whole-matter selection. Retrieved v2 supplies only frozen passages from a ready strict plan.
Conversation v2 retains exact prior-turn context and full admitted dependency union; a new
PDF-enabled thread and its selected-source versus whole-collection-retrieved admission mode are
explicit. Preserve existing bounds until a separate measured decision changes them. Original-only or
blocked previews cannot enter model context; inspect them without dispatch.

The existing `matter-answer-v1` response shape may be retained: a citation still names a supplied
segment and a unique literal quotation. Reconstruct the exact request at admission/dispatch and
response validation, including map/profile/page metadata in context and segment digests. Reuse the
existing worker, processor policy, accounting, receipts, cancellation, fencing and unknown-outcome
handling. No automatic send or new hosted service follows this decision.

Validate each resulting SourceSpan independently, then project it through the immutable page map.
New result/source envelopes carry those derived locations and their map proof. Page numbers in model
prose are not citation authority. Both source text and warnings remain untrusted data.

### 6. Save page-cited answers without weakening publication

For PDF-enabled conversations, retain the current v3 conversation-note format only if its unchanged
origin fields fully bind the selected result, plan, manifest, context and complete source union, and
every admitted dependency has a genuine immutable extraction binding representable by the current
source-reference contract. The strict whole-collection and fully represented selected-source
policies make that possible; do not fabricate bindings for original-only intake. Its SourceSpan v1
citations project to exact PDF pages through the immutable map bound by the new manifest. Add
version-aware owner/database checks and a page-location inspection envelope; do not append
undocumented page fields to v3 note records.

Publication still freezes all admitted dependencies at the displayed revision/head, including
uncited/later admitted attempts, while copying only the deliberately selected answer. A blocked
preview creates no conversation turn, run or admission and does not enter that union. Once admitted,
an attempt remains in the saved dependency union even if it fails, is cancelled or never
successfully sends. The private thread stays private. Human revisions preserve the origin and maps;
colleagues need the complete frozen source union. Receipt replay authorizes that saved union, not
later thread growth. Publication cannot turn a creator-only intake record into a shared committed
source. Any future partial dispatch that includes original-only dependencies needs a new
note/source-union contract and an explicit authority decision before admission, rather than
accidental v3 expansion.

Independent retrieved-answer save is part of the complete milestone too. Its current legacy refusal
must remain until a new `retrieved-answer` origin contract is implemented. Add a new note version
(provisionally 4) and immutable retrieval-origin relation binding run/result/plan/context hashes and
all considered dependencies, not just transmitted/cited sources. Add closed read/revision envelopes
capable of old and new versions. Never masquerade as a conversation origin or strip a new note into
an older four-source envelope. If any necessary conversation-origin semantic cannot be represented
unchanged, version that origin as well before implementation.

### 7. Inspect original pages through a distinct renderer/fidelity boundary

The selected architecture is a thin owned PDF.js page renderer, subject to the adoption gates below,
rather than the full interactive viewer. It receives authenticated, hash-verified original bytes,
uses an owned local worker/asset closure and renders bounded chosen pages to canvas/inert pixels.

No PDF scripting manager, attachment launcher, interactive forms, active document links or arbitrary
annotation HTML is installed. Source PDF content cannot choose network/asset URLs. Bound page
dimensions, total pixels, concurrency, time and retained memory. Abort work and clear canvas/worker
state on denied or changed authority/identity/matter/source; preserve allowed focus/selection only
under the established owner boundaries.

Bind inspection to original hash, extraction/map identity, physical page and renderer/configuration.
Verify page count/ordinal agreement; do not repair disagreements by changing the immutable map.
Display canonical quoted text beside the corresponding original page. The first accepted renderer
provides page-level navigation, not unmeasured span-to-rectangle highlighting. A renderer text layer
does not redefine the canonical offsets.

Add PDF-specific inspection/fidelity contracts and observations rather than relabelling the
DOCX-only fidelity owner. Preserve its distinction between in-app render, external original opened,
features assessed and unassessed. Compare output against an independent renderer/approved reader and
human observation before claiming a fidelity profile. In-app rendering is not signature, redaction,
hidden-layer or legal completeness validation.

Authenticated exact-original download remains a recovery/fallback path. External application/version
and page observations may be recorded, but download alone does not establish in-app inspection or
that the user viewed a page.

## Dependency adoption and release gates

No dependency is adopted by this document.

| Candidate                            | Frozen evidence or proposed role                                                                                           | Adoption gate                                                                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| pypdf 6.21.4 plain/strict, no extras | Research's smaller parser starting point; wheel SHA-256 `33e4fb41ca352810eb4e9838aa0d82d6888a5f8bf682f43e99cce5faa666255c` | Artifact integrity observed below; actual imports, complete runtime/distribution rights and supported Python/native/container closure remain gated. |
| PDF.js                               | Proposed worker/canvas page inspection; exact version remains unselected                                                   | Select and audit exact release/lock/assets, renderer settings, notices, CSP and malicious-input/resource behavior before adoption.                  |
| pdfminer.six 20260107                | Retained comparison candidate, not an automatic fallback                                                                   | Separate configuration, text identity and larger crypto/native distribution audit if later justified.                                               |
| Poppler                              | Conditional independent-render comparison or alternative, not measured in #56                                              | Full binary/dependency/rights/confinement evaluation; do not infer package clearance from a source-license label.                                   |

The research wheel lock (historical source at `e92b35be6b`) and worker (historical source at
`e92b35be6b`) are provenance inputs, not a product install script. On 5 November at 04:29 UTC, a
separate root review downloaded the exact wheel without installing or executing it. Local ignored
evidence `.artifacts/pdf-adoption-root/wheel-audit.json` records the 410,430-byte wheel/hash above,
metadata parity with the research lock, all 63 hashed RECORD entries verified, 1,783,532
uncompressed bytes and no native files. Its 1,605-byte BSD notice has SHA-256
`a97ac230e5f33ef10a5367a850eb01f91f1a0b064e34742c7794d2294557f524`. Metadata declares no
unconditional third-party dependency on Python 3.12/3.13 when no extras are selected; that is not an
import trace or complete OS/runtime/embedded-data rights audit. This closes artifact-integrity
checks only. Reproduce and retain these observations in the eventual dependency adoption record; the
ignored local report is not a shipped manifest or portable release proof.

Ship only the minimal reviewed parser closure, not pip, experiment generators or unrelated
site-packages. Preserve complete BSD/Apache/other component notices, embedded-data notices and
Python/OS runtime obligations; a top-level license label is insufficient.

Use candidate-specific read-only allowlists under the existing native/container parser isolation. Do
not copy the experiment's broad `/lib`/site-packages mounts or add unconfined fallback. Extend
parser startup verification and native/web/image inventories to the actually shipped assets. PDF.js
resource/worker needs must work under an explicitly reviewed narrow CSP without arbitrary origins or
unsafe-eval relaxation; any required policy change needs its own tested diff.

Official sources inspected 5 November:
[pypdf 6.21.4 extraction](https://pypdf.readthedocs.io/en/6.21.4/user/extract-text.html),
[pypdf release](https://pypi.org/project/pypdf/6.21.4/),
[pdfminer layout](https://pdfminersix.readthedocs.io/en/latest/topic/converting_pdf_to_text.html),
[PDF.js examples](https://mozilla.github.io/pdf.js/examples/),
[PDF.js API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html) and
[PDF.js license](https://github.com/mozilla/pdf.js/blob/master/LICENSE). Mutable renderer
documentation is not proof for an unselected future package version. pypdf documents memory-heavy
stream processing and uncertain complex positions; neither parser nor renderer supplies a generic
reading-order/fidelity guarantee.

## Persistence, compatibility and operation

Use new forward migrations for staged MIME/status support, immutable map/inspection records,
versioned projections, original-only plan dependency/status references, new manifest/plan guards and
any new note origin. Preserve historical SQL and wire bytes. Couple each schema change with role
grants, preflight, consumers and upgrade/restore tests; reserve actual migration numbers with
concurrent owners.

No new schema number or direct historical schema-15 → current upgrade is promised. Existing Compose
administration supports exact adjacent transitions and same-ledger replacements only. Stop every
API/worker, migrate explicitly and replace binaries together; no mixed-version rollout. Recovery
includes maps, source warnings, new plan/manifest/result bindings and complete note origins.

## Alternatives and consequences

Adding only PDF MIME/extensions leaves closed contracts, DB checks, canonical configuration, search,
model admission and fidelity incomplete. Silent legacy filtering risks false complete-collection
claims. Automatic parser fallback changes evidence identity. Embedded browser-native PDF objects
give inadequate control over inspection behavior, active content, cancellation and provenance.
Server rasterization is a viable later alternative but adds native runtime, storage and rights
decisions; it is not silently substituted for the chosen renderer gate.

This design adds versioned contracts and acceptance work, but reuses the modular monolith and
existing authority, evidence, journals and release controllers. No new agent/cloud framework or
provider-account requirement is introduced for engineering tests.

## Verification and status

Required evidence is specified in the [implementation plan](../plans/pdf-workflow.md). It includes
real owned parser/renderer execution, exact maps and page citations, truthful mixed coverage,
complete source authorization, compatibility, independent rendered review and populated recovery.
Synthetic model peers verify mechanics; approved real-provider and qualified legal acceptance remain
separate.

Status at this record: design only. No product PDF intake, page renderer, mixed profile, note
extension, dependency adoption or deployment is claimed. Full milestone completion requires the
complete daily workflow, not only successful upload.
