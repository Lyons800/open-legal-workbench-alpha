# Born-digital PDF daily workflow

Date: 5 November 2026. Status: **proposed implementation plan; no product PDF capability shipped**.
[ADR 0070](../decisions/0070-pdf-workflow-contracts.md) owns the proposed contract decisions and
adoption gates. Baseline is schema-23 `main` at `c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f` after PR
#68. Separate ADRs 0068/0069 own interaction increments. Coordinate future migration numbers rather
than assigning them in this plan.

## Milestone and implementation boundaries

Complete a realistic mixed DOCX/TXT/native-PDF matter through upload, original-page/canonical-text
inspection, content search, retrieved questions and follow-ups, page-cited answer saves/revisions,
and reopen after restart/restore. This is a dependency-ordered increment toward the full frontier
legal OS; upload/evidence alone is not the milestone exit. Preserve the current stack and common
authorization/execution owners.

The first PDF profile excludes OCR/scans as an extraction capability, passwords, PDF editing,
signature validation and general visual/reading-order fidelity. Image-only/blank output remains
explicitly text-unavailable, not proof of absence or successful OCR.

Research inputs are PR #56, exact head `e92b35be6b4e87f661ad790fd468469295df16c1`, its measured
report (historical source at `e92b35be6b`) and reproduction protocol (historical source at
`e92b35be6b`). Keep known column/table/rotation failures visible; do not turn thirty reproducible
development payloads into a legal-fidelity score.

## Actual owning paths and consequences

| Owner                                                                                   | Existing behavior                                                                                                                            | Required new work                                                                                                                                 |
| --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/contracts/src/document-schemas.ts`; `workspace.ts`                            | Closed DOCX/TXT MIME envelopes, including ingestion reads                                                                                    | New v2 upload/document/ingestion/affected collection envelopes and compatible legacy errors.                                                      |
| `packages/contracts/src/evidence.ts`; `modules/evidence`                                | Immutable source versions and exact UTF-8 spans                                                                                              | Keep v1 unchanged; add typed immutable PDF-map sidecar and independent validation.                                                                |
| `services/documents/extract.py`; `infrastructure/documents/extractor.ts`                | Fixed four-field stdlib parser response and extractor identity                                                                               | Discriminated PDF result, safe codes, exact package/configuration and bounded mapping output.                                                     |
| `infrastructure/documents/parser-sandbox.ts`; `runtime-verification.ts`                 | Fixed DOCX/TXT operations and native/container allowlists                                                                                    | Minimal PDF-specific closure, owned startup control and hostile-input proof without broad mounts.                                                 |
| `application/ingestion-worker.ts`; `workerports.ts`; `postgres/ingestion-repository.ts` | Fenced publication; initial extraction required for committed originals; retained jobs are creator-only; fixed refusal mapping/configuration | Preserve creator authority; PDF outcomes/map digest in the same completion receipt; correct profile hash; original-only status references.        |
| `postgres/migrations/0003-ingestions.ts`                                                | Historical MIME and error CHECK constraints                                                                                                  | New forward migration; never edit historical SQL.                                                                                                 |
| `modules/source-search/domain.ts`; `postgres/source-search-repository.ts`               | Whole-text passages and DOCX/TXT corpus                                                                                                      | Page-aware mixed profile, separate versioned projection storage, exact hit/page proofs and truthful coverage.                                     |
| `postgres/migrations/0019-source-search.ts`                                             | Document-keyed projection with fixed v1 profile                                                                                              | Preserve old projection/replay meaning; add new profile-keyed tables and grants.                                                                  |
| `packages/contracts/src/matter-retrieval.ts`; `postgres/matter-retrieval-repository.ts` | Literal v1 profile, closed plan and hardcoded index/MIME scope                                                                               | New mixed v2 plans/envelopes, all-authorized-original union, left-joined progress, original-only blocked references and strict dispatch outcomes. |
| `modules/matter-assistant/manifest.ts`; `domain.ts`; `conversations.ts`                 | Exact selected/retrieved/conversation manifests 1–3 and citation decoding                                                                    | New version/mode/context policy; reconstruct exact map-bound requests and derive authoritative page citations.                                    |
| `infrastructure/models/matter-assistant.ts`; `application/matter-assistant-worker.ts`   | Existing configured transport, accounting and captured-receipt validation                                                                    | Reuse execution; dispatch new mode only with exact profile/source-policy approval and request reconstruction.                                     |
| `postgres/migrations/0021-matter-retrieval.ts`; `0023-matter-conversation-notes.ts`     | Exact retrieved schema-2 guard; no ordinary retrieved-note adoption                                                                          | New forward guards and retrieval-note origin; do not bypass by copying only cited sources.                                                        |
| `postgres/matter-conversation-notes.ts`; `contracts/src/matter-conversation-notes.ts`   | v3 full-union conversation-note publication                                                                                                  | Version-aware PDF plan support; unchanged v3 reuse only with complete binding; new page-location reads.                                           |
| `FidelityWorkspace.tsx`; `DocxPreview.tsx`; `modules/extraction-fidelity`               | DOCX-only hashed original/approximate preview and observation contract                                                                       | New PDF inspection/fidelity adapter; reuse stale-generation/authority clearing patterns, not DOCX labels/contracts.                               |
| `App.tsx`; `api.ts`; `assistant/ExactSource.tsx`; `ConversationCitation.tsx`            | DOCX/TXT upload; canonical text/citation inspection                                                                                          | v2 consumers, mixed-scope disclosure, original page plus exact quotation and restored work position.                                              |
| `scripts/release-assembly.mjs`; `web-notices.mjs`; native/container/Compose controllers | Explicit Python files, web assets/notices, current packaged proof                                                                            | Actual parser/renderer asset closure, notices, startup and populated migration/restore acceptance.                                                |

Paths under `modules`, `application`, `infrastructure` and `postgres` above are inside
`apps/server/src`; contract paths are inside `packages`; browser paths are inside `apps/web/src`.
These are existing owners, not permission to access their internals across modules.

## Dependency-ordered review units

### P1: contracts, corpus and adoption proof

Freeze ADR 0070's representation/map/coverage/legacy decisions in generated named contracts and pure
invariants. Build a broader owned corpus with declared original bytes, page order, quotes and
feature expectations before measuring changes. Include an independently reviewed evaluation set.

Pin pypdf 6.21.4 plain/strict only after actual full-runtime/notice/confinement checks. Select an
exact PDF.js release and renderer settings/assets through a separate dependency review before any
install. No generator/runtime/tool follows automatically from the PDF skill or research environment.

Acceptance: exact page-byte reconstruction, zero-length pages, separator boundaries, Unicode,
repeated/cross-page spans, changed maps/configurations, invalid parser results and closed-contract
parity. Define committed/intake original discriminators and deduplication before planning coverage;
preserve creator-only intake and authorize before counts/errors. New legacy mixed-collection calls
fail explicitly instead of omitting PDFs, with atomic new-client/profile negotiation and no filtered
fallback. No inaccessible source leaks. The adoption record names the exact complete closure and
open fidelity/security limitations.

The additive page-map foundation implements the named `pdf-page-map` v1 contract and pure
evidence-owner consistency/projection operations. It preserves DocumentVersion, ExtractionVersion
and SourceSpan v1 unchanged. Validation requires caller-owned byte/page bounds; this does not adopt
the candidate parser's resource profile or enable any PDF admission. The LF page-text profile is the
sole accepted map policy in this increment; it is not a registry of accepted runtime parsers.

Validated maps are deeply frozen copies. The kernel verifies supplied version links, canonical
bytes, page intervals/digests, map digest and exact SourceSpan projections; it cannot verify
original PDF extraction truthfulness, authorization, persisted immutability or
one-map-per-extraction uniqueness. Future publication/storage must own those guarantees. Tests use
authored strings only. P1 still requires broader owned PDF corpus, actual parser/renderer closure
and independent adoption proof; the full milestone remains P2–P5.

### P2: durable PDF intake and original-page inspection

Add the owned PDF parser profile and explicit v2 transport/browser flow, forward MIME/status/map
migration and constrained grants. Original, canonical extraction, immutable map, warning state,
completion receipt and outbox publish atomically under the current lease and authority checks.

Add the thin page renderer and PDF-specific inspection binding. Verify original hash and page count;
display the original page beside canonical text, with extraction/renderer limitations. Bound
rendering work and clear state on authority changes. Source/evidence reads retain exact version
identity.

Acceptance: PDF upload → persisted status → original/text inspection → page-2 Unicode evidence →
reload/reopen. Cover cancellation, lease loss, lost completion acknowledgement, malformed/empty/
encrypted/large inputs, blank/image-only pages, invalid maps and source revocation. This unit is
useful intake/inspection, explicitly **not completion of the PDF milestone**.

### P3: mixed content search and frozen retrieval

Implement separate `pg-page-words-v1` projections over the accepted mixed corpus. Start coverage
from all currently authorized committed originals UNION creator-authorized retained intake
originals; deduplicate completion by reserved original identity/hash, then left-join
extraction/map/projection progress. Never start from ready/indexed rows. PDF passage planning is
page-bounded; exact hit text resolves against the full extraction. Show
pending/failed/encrypted/unsupported/text-unavailable originals explicitly, even with zero hits.
Search can return represented hits with incomplete coverage; it cannot infer matter-wide absence.
Authorization precedes every count and status.

Add `pg-ranked-page-terms-v1` v2 plans with discriminated committed/original-only dependencies,
immutable source/map union, page proofs, coverage and exact context budgets. Never fabricate
`ReviewInputDocument` extraction/text bindings for retained inputs. Existing v1 plans stay
unchanged. Whole-collection plans refuse dispatch for any pending/failed/unsupported/entirely
text-unavailable original, missing required map/projection or scope cap. A readiness change requires
replanning. Text/index readiness never asserts complete visual or semantic reading order; disclose
empty-page and known ordering limitations separately.

Implement the bounded selected-source v2 contract/preview alongside that strict whole-collection
policy: deliberately choose one-to-four fully represented authorized sources, including PDFs, within
the existing selected-source text budget. Label selected scope and other originals outside it. A
failed retained intake must not trap the user: they can inspect its outcome, deliberately work on a
selected ready set or use a proposed creator-authorized resubmission UI through ordinary upload with
a fresh operation. Preserve previous input/job provenance; baseline has no user-retry API. Internal
retry progress is not an immutable job outcome. No automatic scope conversion, hidden exclusion or
claim of whole-matter completeness. Generalized exclusion/partial dispatch remains a separate future
contract decision.

Acceptance: a decisive PDF-only clause is found in a mixed collection; repeated clauses on different
pages resolve to the right global range. Stage a pending/failed PDF without a committed extraction:
its creator sees incomplete coverage, a blocked whole-collection plan and a usable explicitly
selected-source preview; another member cannot infer the private intake. A completed intake counts
once. Denied committed PDFs affect neither counts nor errors. Test entire empty text versus an empty
page in a text-bearing PDF, misleading keyword matches, conflicting versions, missing clauses,
capped scope, missing map/projection, cancelled intake and failed index rebuild. Frozen blocked
plans remain blocked after progress changes; exact historical replay retains its identity.

### P4: PDF-enabled Assistant and conversations

Implement the new internal manifest/mode, selected/retrieved/conversation context policies and
versioned HTTP/browser envelopes. Make selected-source v2 admission an explicit one-to-four-source
path with its own frozen scope/preview; make whole-collection retrieval nondispatchable under P3's
strict rules. New context binds exact PDF maps and includes honest representation and page
limitations. New PDF-enabled threads preserve their explicit selected/retrieved mode and full
admitted source union. No PDF original, image or attachment is sent under this text-only profile.

Reuse current processor preflight, shared budgets, admission/lease/policy locks, explicit submit,
response receipts and independent decoding. Validate unique literal segment quotations into
SourceSpan v1, then derive page-citation projections. Model-generated page strings are untrusted.
Existing source unions, including uncited sources, stay authoritative throughout.

Acceptance with an owned synthetic HTTPS peer: inspect exact PDF context → answer → follow-up →
click page citation and canonical quote → reload. Exercise processor-policy/source revocation before
admission/dispatch/read, Unicode and ambiguous quotes, stale plans, insufficient text, unknown
dispatch, cancellation and crash/recovery. Verify no model admission for an original-only or blocked
preview: no turn/run/admission is created. Verify no accidental automatic selected-scope fallback.
An admitted failed/cancelled attempt still binds its full dependency set even without a successful
send. Synthetic success is mechanical evidence; real-provider and qualified legal acceptance remain
separate authorized work.

### P5: explicit saved work, restored provenance and whole-workflow acceptance

Support page-cited conversation-note save/revision through v3 only if unchanged origin fields bind
the new result/plan/manifest/map semantics fully and all admitted dependencies have genuine
immutable extraction bindings. Blocked original-only previews create no turn/run/admission and never
enter the admitted union. Preserve all admitted attempts at the save cut, including uncited, failed
or cancelled attempts that never successfully sent. Add database checks and page-location
projections; do not expand creator-only intake sharing through publication. Independently retrieved
answers receive the new full-union retrieved-note origin/read/revision contract; keep legacy
adoption refused until that owner is complete.

Acceptance: edit/save an answered turn or independent retrieved result, reopen page citations,
revise prose without changing immutable origin, read as a source-authorized colleague without
private-thread access, revoke an uncited source and conceal the entire affected note. Lost-save
acknowledgements reuse the exact operation and cannot create duplicate notes.

Populate old and new originals/maps/plans/results/notes, restart, back up, upgrade through the
accepted adjacent path and restore into a fresh target. Verify complete row/privilege fingerprints,
exact quote/page identities, full-union restrictions, immutable origins and receipt replay.
Independent rendered/actual-diff review and complete built-CSP/Vite/forwarded/packaged consumers
must pass before claiming the full PDF milestone.

## Original visual inspection and runtime acceptance

Page-map correctness and rendering fidelity are separate. Compare owned originals in the pinned
in-app renderer against an independent renderer/approved reader and human observations for columns,
tables, rotation, fonts, clipped content, empty/image pages and supported annotation appearances.
Retain known mismatches, assessed dimensions and actual renderer/device versions. No generic
reading-order, signature, redaction or hidden-layer guarantee follows.

A downloadable original is useful fallback, not evidence of in-app inspection. If a supported PDF
cannot render under the owned safe profile, show explicit failure and record that fidelity remains
unassessed. Do not silently switch to a browser-native embedded viewer or external upload service.

Parser acceptance covers stream expansion, malformed CMaps/fonts, nested objects, page/output caps,
timeouts, allocation, stdout/stderr floods, descriptors, network/filesystem/fork attempts and
kill/reap behavior. Test actual 2 MiB boundaries, not only the research's reduced 1024-byte control.
Run the exact closure in native, container and independent clean-runner releases.

Renderer acceptance includes same-origin pinned assets, worker teardown, no active content/actions,
pixel/time/memory bounds and no stale page disclosure during source/identity change. Inspect the
actual PDF.js assets and third-party font/CMap/WASM notices; an Apache package label alone does not
audit the shipped distribution. The current DOCX iframe/CSP and Python stdlib profile do not
automatically establish this new boundary.

## Validation and release claims

For implementation, run the applicable `pnpm check`, isolated integration and complete browser
controllers, plus native recovery/smoke and container/Compose CI. Use owned disposable targets and
generated contracts, retain exact command/head/configuration identities and independent reviews.
Never run regression controllers against the development database or use real client/provider
payloads as fixtures. Do not claim a test passed until its exact run finishes.

A complete engineering milestone requires upload, inspected original pages, mixed search,
PDF-enabled answers/follow-ups, page-cited saved/revised notes and fresh restore. Broader PDF
fidelity, approved real-model processing, jurisdiction-specific legal usefulness, independent firm
operation and the full legal OS remain separate acceptance layers.

All new migrations preserve historical SQL. Stop all runtimes and replace binaries together under
the documented protocol. The historical direct 15 → 23 Compose jump remains unsupported; no new
direct jump or rolling-upgrade compatibility is asserted.
