# ADR 0043: Exact candidate text comparison and human observations

Date: 29 October 2026. Status: implemented on the candidate comparison topic branch. Extends
[ADR 0042](0042-browser-candidate-preparation.md); candidate execution remains opt-in.

## Decision and scope

A completed, private unapproved candidate can be compared with its exact original and saved proposal
version. Independently extract normalized text from the saved final DOCX bytes using the existing
bounded Python parser, then compare the entire result with the original normalized extraction after
one exact UTF-8 half-open replacement. Show the original passage, replacement, full prepared text,
original text and extraction warnings in the proposal workspace.

A reviewer can append **Matches proposal** or **Needs attention**, with attributed notes. A positive
observation requires exact whole-text equality; Needs attention requires nonblank notes. Neither
choice changes the original, proposal decision or artifact approval. The record concerns normalized
text only; formatting, omitted stories, legal content, Word appearance and download remain outside
this capability. There is no model or provider call.

## Owned boundaries and provenance

The pure candidate-comparisons module validates exact candidate/run/manifest/receipt/final-byte
identity, frozen proposal version and replacement hash, original/extraction IDs and hashes, evidence
range, source input-set identity and extractor provenance. Its deterministic comparison digest
includes complete original and observed text, expected and observed text hashes, warnings and parser
ID/version/configuration/source hash. Random record IDs and timestamps are excluded. Browser and
server use the same contracts-owned canonical payload helpers and independently compute digests.

The application orchestrates authorization, independent extraction and persistence. A separate
PostgreSQL repository owns comparison snapshots and observations. The existing candidate journal
reader was extracted without changing its integrity checks; the new source loader additionally
validates the full produced receipt and exact historical proposal/extraction material. It never
selects the latest proposal as a substitute. Review inputs are immutable in this schema; their hash
must equal the frozen candidate input-set hash. Current access to every review source, including
uncited inputs, is checked before any material read, replay, final disclosure or observation commit.

Independent parsing runs outside database transactions. Final bytes are copied and rehashed before
the existing bounded parser, with its five-second deadline and two MiB normalized-text ceiling. The
new adapter admits at most two concurrent comparisons and pins the actual parser source hash. An
unavailable source does not prevent API startup or access to frozen comparisons; new extraction
fails generically until a valid pin is established at restart. This reuses the existing process and
resource boundary; it does not adopt the independent OS-isolation branch or claim a sandbox.

## Read, freeze and append protocol

1. Before any observation, GET computes an ephemeral deterministic comparison without writing a
   database record. Reauthorize and recheck immutable material after parsing, including on parser
   failure. A failed parse never substitutes the proposed text for actual output.
2. The first successful observation atomically retains that comparison, the append-only reviewer
   record and an outbox event. One frozen comparison is allowed per candidate run. A concurrent
   different projection conflicts rather than creating competing interpretations.
3. Once saved, GET and later observations reuse the exact frozen text and extractor provenance.
   Validate it against freshly authorized immutable candidate/source material; do not silently rerun
   a newer parser or move observations to another projection. Existing observations remain readable,
   and new observations can review that frozen projection, if the parser is unavailable. A future
   explicit re-extraction/version-selection capability requires a separate decision.
4. Final history reads take the same per-run lock as the first freeze and return the selected frozen
   comparison together with its observations. A GET racing the first save cannot combine one
   projection with another's history.
5. An observation operation UUID is unique per principal/review. Current authorization precedes
   exact replay; different run, binding, verdict or notes under that UUID conflict. Exact committed
   replay does not invoke the parser. New operations append independently, with a maximum of 100
   observations per run. Reviewer UUID, display-name snapshot and time are server supplied.

Historical proposal versions remain inspectable and can receive exact historical observations. They
never approve the current proposal or transfer to another candidate. Original, candidate bytes,
comparison text and human observations remain distinct immutable entities.

## Browser lifecycle

A separate comparison controller lives above the inspector's authorized conditional, alongside the
existing proposal and preparation controllers. It conceals content and aborts reads on focus,
visibility, Activity cleanup and identity changes. Fresh authorized proposal/candidate/comparison
reads precede disclosure or save; semantic checks verify IDs, byte offsets, full-text hashes,
comparison digests and server-attributed acknowledgements. Different comparison identities mark an
unsaved draft stale rather than rebinding it.

An uncertain POST retains its exact operation and arguments in memory. Synchronous cross-controller
locks cover proposal mutations, entry from Findings, candidate preparation and history selection.
They avoid both a render-delay bypass and a self-blocked Retry action. A known late acknowledgement
retires the saved intent and refreshes authorized state; hidden settlement cannot leave old notes as
an apparently unsaved new observation. No draft is persisted in browser storage. After a reload,
inspect saved history before submitting a fresh operation.

## Contract, storage and compatibility

Add closed v1 schemas for comparison binding/content/workspace, observation input/record and their
two responses. Existing candidate and proposal wire shapes remain unchanged. The authenticated,
origin-protected, no-store routes are `GET .../candidate-preparations/:runId/comparison` and
`POST .../:runId/observations`. Responses contain bounded text/provenance and observations, never
raw/final DOCX bytes, full private runtime receipts or a download/approval action.

Migration 0011 adds two immutable tables with exact relational bindings, history indexes and
restricted select/insert grants. Application startup does not apply it. No dependency or document
runtime enforcement policy changes. Explicit normal migration/backup procedures still apply to
operator-managed databases; disposable test controllers own their separate schemas.

## Research and acceptance

[W3C PROV-DM](https://www.w3.org/TR/prov-dm/) informs the separation of derived comparison content,
its producing extraction and the attributed human record. Microsoft's
[WordprocessingML structure](https://learn.microsoft.com/en-us/office/open-xml/word/structure-of-a-wordprocessingml-document)
distinguishes the main story from headers, comments and other parts; exact main-text equality cannot
establish complete document fidelity. React's
[Activity lifecycle](https://react.dev/reference/react/Activity) explains why effect cleanup must
not discard a write's logical intent or let hidden acknowledgements restore stale form content.
These sources inform the design, not a claim of standards certification.

Acceptance covers UTF-8/BOM/repeated passages, whole-document differences, final-byte and version
mismatches, parser refusal/unavailability, readonly GET, frozen histories, exact concurrent replay,
competing first projections, coherent read/freeze races, rollback, source revocation during parsing
and saving, immutable SQL privileges and real browser focus/identity/Activity lifecycles. The
browser producer creates owned, independently extractable DOCX ZIPs but remains synthetic; the
distinct compiled confined-adapter/database gate also compares and records an observation on its
real final bytes. Word/corpus, tracked final delivery, approval/download, distribution and supported
self-host assembly retain their independent gates.
