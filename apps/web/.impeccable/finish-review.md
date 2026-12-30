# Source and evidence workspace: finish record

Independent root visual review passed for this source/evidence surface. The review covered the final
desktop and phone reading views and the actual permission-denied state. Source/evidence hierarchy,
visible actions, phone push/tab navigation and cached-content eviction passed with no remaining
visual fixes. This is the scope of the verdict; it makes no editor or model-quality claim.

## Evidence checked

- `review/desktop.png`, `review/mobile.png`, `review/tablet.png`.
- `review/mobile-evidence.png`, `review/mobile-sources.png`, `review/mobile-navigation.png`.
- `review/docx.png`, `review/upload-error.png`, `review/permission-denied.png`.
- `review/source-details.png`, `review/empty-matter.png`, `review/first-install.png`.

The required desktop, phone and tablet captures were recaptured through the built static origin on
port 4310 after the CSP-safe validator change. Extra DOCX/error captures show the same visual
system. All visible records are explicitly synthetic test fixtures in a disposable QA database.

## Validation

The complete built-browser workflow passed: real matter creation, TXT upload, native Unicode range
selection, literal quotation location, ambiguous/altered-quote rejection, exact UTF-8 offsets,
evidence save/resolve, reload persistence, provenance, locally loaded fonts, three screen widths, no
horizontal page overflow, and drawer keyboard focus/Escape behavior. No runtime exceptions were
recorded under the unchanged strict CSP.

Additional real-response tests delayed the document list, evidence list and save response. Mutation
gates preserved results and drafts; repeated resolution and text-tab return scrolled to the exact
passage. Real DOCX ingestion showed tracked-change/table limitations and saved an exact quotation;
an invalid DOCX was rejected without replacing the existing source. An authorized test revoked one
synthetic document grant in the temporary database: the actual server denied resolution, cached
text/quotes disappeared, Ready/Save disappeared and a fresh document read rechecked access. The same
single grant was restored afterward.

Five Node tests cover Unicode byte conversion, BOM/whitespace/composition preservation, ambiguity,
malformed ranges/surrogate boundaries and mismatched historical text. Formatting, TypeScript, ESLint
and the web production build passed. The React best-practices check covered actual request
dependencies, effect cleanup, mutation races, stable callbacks, derived state and memoization of
large-text byte calculations.

## Design inspection

Impeccable's mechanical detector returned no findings. Taste source lint reported no failures and
only the intentional provenance monospace and floating-dialog shadow. The final live inspector
reported no failures at 1440, 1024 and 390px. Uploaded Unicode emoji were explicitly allowed because
changing source characters would violate the evidence contract; no emoji decorate the interface.
Remaining advisories cover compact metadata, a lightly warm neutral list surface and the deliberate
empty area beneath a one-file phone list. Screenshots were opened and inspected.

The concept roll was degraded and supplied no remote challengers or boards. The delegated code-led
direction, actual tokens, typography and responsive behavior are documented in root `DESIGN.md` and
the local design sidecar. No generated raster assets ship in the application.
