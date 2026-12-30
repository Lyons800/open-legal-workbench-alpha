# ADR 0074: Explicit mixed-document intake and read contracts

Date: 5 November 2026. Status: **proposed; contracts only, admission disabled**. Dependency: ADRs
0070 and 0073. Baseline: `b10cc43081537f3f2428a41d3b9127c200d2715c`.

## Compatibility and scope

Add closed named v2 contracts for upload, retained ingestion, operation reconciliation, original
references, document lists/details, original bytes and negotiated capability. The
`mixed-docx-txt-pdf-v1` profile is explicit. Do not widen the old upload MIME union, ingestion
serializers, document views or immutable DocumentVersion, ExtractionVersion, SourceSpan and
PdfPageMap v1 records. Existing generated schema bytes must remain identical. Registering schemas
does not install routes, make a worker available or enable PDF admission.

This increment supplies structural consumer boundaries. It does not establish current authorization,
source/hash/ID equality, byte length, page-map/text/offset semantics, parser execution, index
coverage or full corpus completeness. Application/domain owners must validate these separately
before any response, publication or model dispatch. Native JSON Schema and the browser's CSP-safe
interpreter must accept and refuse the same wire shapes.

## Original identity and representation

A committed original has its genuine immutable DocumentVersion v1. A creator-retained original has
its intake, reserved document identity, matter, original hash, MIME and byte length. An unfinished,
failed or cancelled upload has no invented committed document, extraction or map. After success,
deduplicate by the reserved document ID and original hash, and require current document
authorization. An old creator receipt cannot override revoked document access.

List summaries contain metadata and representation references, never extracted text. Details
distinguish legacy canonical text, exact PDF page text, and an explicitly unavailable
representation. Unavailable reasons retain missing extraction/map, unsupported profile, invalid
representation or input-limit originals in the user's source inventory. Do not silently omit them.
Only the matching MIME may use a legacy or PDF representation. Empty physical PDF pages remain in
the map. `no-extractable-text` does not mean scanned, legally empty or meaningful AI context. This
v2 PDF consumer applies a 128-page limit without narrowing historical map v1.

The owner must authorize the full committed-plus-creator-retained union before disclosing format,
status, counts or errors, then join representations/maps/indexes. Another creator's unfinished
original is not shared by matter membership. Bind every repeated ID, hash and MIME to the same
authorized source; structural contracts alone cannot enforce those equalities.

## Queue outcomes and uncertain-response recovery

Jobs discriminate exact legacy/PDF intake profiles. PDF jobs carry their initially bound full
configuration digest. Queued retry history may retain its existing generic error; claim clears it.
Authorization-driven cancellation may retain `ACCESS_REVOKED`. Failed jobs require one of the
existing six generic safe codes. Only failed PDF jobs may add a closed PDF-specific code; queued,
running, cancelled and successful jobs carry no stale PDF-specific error detail. No stderr, source
text, worker lease, internal path or raw provider payload belongs in these views.

V2 submission requires a client operation UUID; PDF submission additionally binds the exact
requested configuration. The separate reconciliation shape distinguishes not staged from a retained
staged job without re-uploading bytes. **Persistence is pending schema 26**: reserve an immutable
firm/actor/matter/operation mapping to one staged job in the caller transaction. Its argument digest
binds protocol/profile, exact filename, original hash/size and requested configuration, excluding
server IDs and clocks. Reauthorize and replay that mapping before testing present runtime
capability, so an uncertain-response retry retains its original intent even when runtime
availability changes. Different intent conflicts. Do not expose these public operations until their
atomic implementation and creator-isolation tests pass.

## Pagination, capability and remaining gates

Lists require an explicit next cursor and contain at most 500 entries per page. A null next cursor
is pagination state, not a claim of extraction or index coverage. Lists deliberately have no
whole-corpus `complete` or `total` promise. Strict whole-collection dispatch must still evaluate the
full source union, including inputs beyond display/candidate limits. Explicit selected-source
recovery must remain an explicit user action, never automatic narrowing.

Capability is either unavailable with a closed safe reason or available with the full exact runtime
configuration and fixed input/page/text limits. Only current authorization plus the complete
consumer/guard admission gate can produce available. The initially deployed response must remain
unavailable; schema fixtures with available=true are validation examples only.

The complete upload → original/page inspection → mixed search → selected/retrieved/conversation
answers → page-cited saved/revised notes → populated restore workflow remains the milestone. Before
admission, implement the v2 owners and frontend, schema-26 operation identity, actual
runtime-to-store proof, full legacy collection/direct-source guard matrix, mixed coverage and source
restrictions. Browser selection/caret/access recovery, original rendering, real-model legal
usefulness, Word fidelity and independent firm acceptance retain their separate gates.
