# Matter source content search

Mode: Operate. Target: `apps/web/src/App.tsx` Files workspace and `apps/web/src/source-search/`.
This extends the user-selected Ace Lightbound/Langdock workspace; root loaded Impeccable context
once for App.tsx. No new visual world, font, navigation destination, hosted dependency or
design-token change is authorized.

## Direction contract

**THESIS:** A passage is one step from its source. Search current-matter file content, inspect the
intended immutable occurrence, and deliberately save ordinary evidence.

**OWN-WORLD:** Keep the neutral rail, inset white frame, flat ledgers, fine seams, local Public Sans
controls and Source Serif quotations recorded in DESIGN.md. No decorative motion.

**STORY:** The lawyer sees the searched scope and authorized indexing coverage, reads literal
passage previews, then opens canonical context and the existing evidence inspector. Search is
independent of model processing and does not attach evidence to notes.

**FIRST VIEWPORT:** A compact Files / Search file content control sits above the existing left pane.
Search uses a 340px desktop ledger (300px at the existing tablet breakpoint), with a labelled native
field and Search action above coverage and results. The existing reader occupies the right. Phones
replace results with the reader and provide Back to results with restored focus and scroll.

**FORM:** Incumbent list / reader / evidence arrangement, extended in place. The user pinned this
world; no direction roll or replacement composition was needed. Seed reference: none (incumbent
extension; no concept seed run).

**FINISH:** unreviewed and undocumented is unfinished; this build ends with the finish review, the
verdict, DESIGN.md, and every shipping raster carrying its provenance

## Behavior and verification boundaries

- POSTed queries remain private in principal/matter memory. All-word `pg-simple-words-v1` matching
  has no phrase, stemming or search-operator promise. At most 20 passages per live page and the
  first 500 accessible ready sources; partial index coverage stays explicit.
- Each preview retains escaped canonical text in the DOM, with a six-line visual clamp and an
  explicit preview/full-passage action. Full immutable identity remains inspectable; accessible
  descriptions include the quotation and extraction/byte identity for duplicate filenames.
- Exact opening independently verifies document/extraction identities, hashes, literal quote and
  UTF-8 boundaries. A validated live selection updates the existing source URL without a query.
- Generation, current selection, active area and identity boundaries fence replies. Denial clears
  both search and underlying Files caches. Hidden panes, focus, sign-out and matter changes do not
  restore old source content.
- Ordinary evidence save first recognizes a currently authorized exact existing span. An ambiguous
  acknowledgement retains its passage in this matter's private recovery map. Only positive read
  confirmation resolves it; absent or failed reads leave Check saved evidence and block another
  create. This is browser recovery, not an exactly-once server guarantee or a durable operation
  receipt. A full tab reload does not retain the in-memory recovery map.

## Completion appendix

Completed on 3 November 2026 as an extension of the incumbent Files workspace. The implementation
adds the localized Files mode, source-search hook/model/component/CSS and exact-passage opening into
the existing reader and ordinary evidence inspector. It adds no navigation destination, replacement
visual world, font, design token or shipping raster. Root `DESIGN.md` and the existing sidecar at
`apps/web/.impeccable/design.json` are preserved.

### Comparison with the incumbent system

The implementation reuses `SearchField` and `Button`, the neutral selection/hover/warning tokens,
Public Sans interface text, Source Serif literal quotations, fine ledger rules and the existing
reader/evidence controls. The 340px search ledger, 300px tablet ledger and full-width phone results
are the task-local adaptation committed above; they do not replace the ordinary Files list widths.
Six-line previews preserve literal text in the DOM and lead to the full passage. Native version
disclosures wrap long identities. The existing Text/Evidence tabs and phone Back action preserve the
incumbent reader pattern, with at least 44px phone actions. No system-level visual drift was
observed in the sampled code and representative desktop results, phone inspector and all three
corrected unknown-save captures. The independent finish reviewer inspected all thirty captures.

### Verification evidence

The integrator's final `pnpm check` passed, including 578 tests: 294 contracts/server unit tests,
162 script tests, 94 web tests and 28 Python tests. Isolated PostgreSQL integration verification
passed 405 tests, including the genuine schema 18 → 19 upgrade and earlier transition coverage. The
final built source-search controller passed all eleven cases with exit code zero; the eleven Vite
source-search cases also passed. The focused cases exercise more than four sources, duplicate
filenames, repeated Unicode occurrences, cross-document URL/save/reload, query limits, no matches,
partial coverage, transport recovery, obsolete query/page/selection replies, hidden revocation,
phone Back, an uncertain evidence save with a failed confirming read, matter changes and sign-out.

The twelve complete browser reports archived in `.artifacts/source-search-verification/browser/`
record 448 passing cases, with no unexpected, flaky, skipped or retried cases. This includes the
final forty forwarded cases; their controller completed with exit code zero in
`.artifacts/source-search-verification/jobs/final-forwarded.exit.json`. The final built-search
controller's corresponding exit record is also zero. These are local verification results; hosted
Docker/Compose proof, full CI at the committed PR head and native release assembly remain pending PR
evidence. No real-provider, deployment, production or legal-quality acceptance is claimed.

### Render review and bounded correction

The current thirty built screenshots in `.artifacts/source-search-design/` cover ten states at
1440/820/390px: results, exact passage, evidence inspector, no matches, searching, partial coverage,
transport failure, unavailable version, Back to results and unconfirmed evidence. The final built
eleven-case source-search run passed with capture enabled and supplies the current capture set.
Review used two batches: the initial complete rendered set, followed by the three corrected
unknown-save views. The root integrator and independent reviewer inspected all thirty; the reviewer
then independently reopened the corrected unknown-save view at every width. These are synthetic
private test artifacts. No shipping raster needs new provenance.

The once-only detector result at `.artifacts/source-search-design/detector.json` is `[]`; it was not
rerun. The five-section independent report at `.artifacts/source-search-design/finish-review.md`
found one material ambiguity: an unqualified zero and “No evidence saved yet” could imply a failed
write after an unsuccessful confirming read. The bounded correction shows `?` for the desktop count,
“Evidence (unconfirmed)” in the narrow tab, and “No saved evidence confirmed” with a Check saved
evidence cue. It retains the exact passage, recovery action and blocked repeat save. Positive
exact-span confirmation restores the ordinary count. The final built cases cover these qualified and
confirmed states.

The independent follow-up at `.artifacts/source-search-design/finish-verdict.md` records
`verdict: resolved`, no remaining finding for the scoped correction and `disposition: ship`. The
design finish gate is complete for this extension; the release-proof limits above remain.

The evidence recovery map remains private browser memory and is lost on a full tab reload. Positive
read confirmation of one exact span after one observed POST does not establish server idempotency,
exactly-once writes across reloads or concurrent tabs, or a durable operation receipt. PDF intake,
automatic retrieval, note evidence links and model conversation were not added by this slice.
