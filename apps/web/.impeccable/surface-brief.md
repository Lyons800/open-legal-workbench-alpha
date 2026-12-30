# Source workspace

Operate surface for lawyers collecting sources and keeping exact passages. The first install is
empty; every matter, document and quote comes from the persisted local API. No provider, editor,
review or legal-research capability is implied.

## Direction contract

The original direction record below is historical. The current user-selected authority is the Ace
Lightbound/Langdock workspace direction in DESIGN.md. Its document-first refinement uses a 224px
global rail, 240px source list and an optional desktop evidence inspector. Ordinary reading starts
without the inspector; selection or a recovered passage opens it. Extraction notes use a compact,
reopenable disclosure with a material summary that remains visible. Files and Assistant share that
control. Complete source identity remains inspectable. These refinements preserve the original task
and authority boundaries, rather than adopting competitor product claims or assets.

THESIS: The source leads. Matter navigation, a compact source list, the reading surface and evidence
inspector express one question: what does this source say, and can I preserve the exact passage?

OWN-WORLD: Achromatic-ledger app direction, seed 496707782. Neutral light chrome, warm-gray paper,
Public Sans UI and Source Serif 4 exclusively for source quotations. Green marks exact source
selection and successful evidence resolution. No charts, metric cards, decorative images or motion.

STORY: Create a matter, upload an owned source, read the extraction, select or locate a literal
quotation, save it, then resolve it against the same version. Inspect parser provenance on demand.

FIRST VIEWPORT: At desktop, 220px matter rail and 220px source list lead to a flexible paper reader
and 300px evidence rail. The source is the largest region. Upload sits in the matter header. At
tablet widths evidence becomes a tab; on phone the source list pushes into a reader with Back.

FORM: Delegated direction, grounded candidate 6: archival reading-room slip, translated into type,
paper tone and an exact passage highlight, with standard web controls. seed:6d047aa1af8ece7e. The
concept roll was degraded and supplied no remote challengers or quality-bar boards. The parent task
delegated visual decisions; no user interview or claim of aesthetic approval is inferred.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the
verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Working inventory

- Matters: title, reference, one of four explicit jurisdictions and creation time.
- Sources: filenames, actual byte lengths, creation time, ready state and parser warnings.
- Reading surface: complete normalized extraction, preserving whitespace and code points.
- Evidence: literal quotation and half-open UTF-8 offsets, bound to source/extraction versions.
- Provenance: immutable version identifiers, actual extractor and SHA-256 values.
- Empty install: Create matter; empty matter: Upload source; no invented sample records.
- Loading: static layout placeholders; mutation pending: explicit processing or saving text.
- Failure: problem and retry in the affected pane; rejected ambiguous quotes do not save.
- Signature interaction: saved exact quotation resolves to a restrained highlight in the source.
- Responsive regions: matter drawer, source-list/detail push, text/evidence tabs.

## Scope allowances

App-screen rules allow thin structural rules, neutral outlined controls, a dialog shadow and
monospace version/hash identifiers. The second typeface has one job: source text and quotations.
Original formatting differs from normalized text and is never presented as a Word preview.
