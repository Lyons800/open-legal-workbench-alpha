# ADR 0069: Native canonical-source selection and highlight continuity

Status: accepted interaction contract; implementation and exact-head acceptance pending.

## Context and measured behavior

The canonical extracted-source reader captures a native selection on pointer/key release, then
changes a plain text node into prefix, `mark`, and suffix nodes. On unchanged main
`c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f`, real forward/backward mouse selection of owned Unicode
text succeeds before pointer release, then collapses to source offset zero when the evidence
highlight renders. Native Copy leaves the fresh clipboard sentinel unchanged. A real key release
during an existing mouse drag triggers the same defect. The existing programmatic DOM Range
inspector test passes because it checks the extracted quote, not the browser selection afterward.

A handler-free browser control preserves the same selection, copies exact text and supports
Shift+Arrow extension of an existing mouse range. Pure Shift+End creation from an ordinary
noneditable source did not create a range in the owned Chromium profile; this is not evidence of an
application keyboard bug. The exact-quotation locator remains a separate keyboard path.

A second owned control uses the CSS Custom Highlight API with an independent range and a same-origin
external stylesheet under the unchanged CSP. It preserves the original text node and native
forward/backward range, Copy and Shift+Arrow extension on built, Vite and forwarded surfaces. See
[research and provenance](../research/source-selection-continuity-2026-11-05.md).

## Interaction contract

- A native range wholly inside the same canonical source keeps its exact anchor, focus and direction
  when the application shows or updates its evidence highlight. Copy and native extension operate on
  that range. Highlight styling does not become a replacement selection.
- Do not move focus for an ordinary capture, replay a selection after a new pointer/key/focus
  choice, or retain native selection across concealment, reauthorization, source replacement,
  identity change or unmount. Existing deliberate source-result navigation focus remains explicit.
- Keep the extracted text byte-for-byte unchanged. Native positions are UTF-16 positions in that
  exact text; existing half-open UTF-8 passage conversion, surrogate checks and literal quote
  validation remain authoritative. Do not normalize, expand graphemes or fuzzy-retarget a range.
- Saved evidence, exact search results and located quotations retain visible highlight and
  deliberate jump behavior. The inspector exposes the literal selected quotation independently of
  highlight color or assistive-technology support.

## Decision and alternatives

Prefer stable source text with CSS Custom Highlights when the constructor, registry and selector are
available. Its own independent highlight range must not alter `window.getSelection()`. Register only
the current exact source's checked character offsets. A source-owned layout effect clears the
Highlight's ranges and conditionally removes only its own registry entry on replacement and
concealment/unmount. No protected range may survive in the document-wide registry after that
lifecycle boundary. A separate owner/text/actual-visibility cleanup removes only native ranges
intersecting this source, including cross-boundary selections, without clearing an unrelated
editor's selection. Native selection cleanup is independent of highlight-offset replacement. Actual
responsive visibility follows the existing 1280px media query; widening an evidence-tab layout must
paint the now-visible source again. Media state is re-read after Activity concealment. Highlight
type remains generic `highlight`, never an error or legal judgment.

The capability fallback retains ordinary `mark` rendering and an event-local, consumed selection
snapshot. Capture only an already validated own-source native range. Restore in the immediate layout
commit only for the same source identity, canonical text and still-focused reader; cancel on
intervening pointer/key/focus intent and on concealment. Never call `focus()`, defer replay, persist
private text or restore across an authority refresh. Force the absent-API branch in owned browser
tests; unsupported browsers must retain highlight and passage navigation.

Plain `mark` with manual replay everywhere would retain existing element semantics but unnecessarily
reconstruct browser selection on supported platforms. CSS Highlights alone without a tested fallback
would silently remove marking/navigation on older browsers. Overlay rectangles, hidden duplicate
text and a custom selection/keyboard engine introduce geometry or accessibility ownership beyond
this bounded canonical-source fix.

The old element-based jump needs a source-owned exact-range scroll adapter in the stable-text path.
It handles vertical navigation in the existing wrapped canonical reader, not arbitrary horizontal or
editor scrollers. It must scroll that reader, not change selection or focus, and must be verified
with a long owned source. A search passage taller than its viewport is aligned to the same
range-centered visible intersection as the existing mark path; this does not assert that every
matching term in that passage is visible at once. The fallback keeps element-based scrolling.

## Evidence and acceptance limits

The baseline focused run had twelve tests: six passed (existing inspector and handler-free native
control on each surface) and six failed as expected (mouse/copy/extension and native-drag keyup
capture on each surface). The separate stable-text comparison passed three of three. These are
original c63 production-source measurements, not a failed draft implementation.

Exact-head acceptance requires real forward/backward Unicode drags, native Copy and Shift extension,
stable text/range identity in the primary path, forced-fallback behavior, exact saved UTF-8 spans,
long-source saved/search jump, focus intent and synchronous registry cleanup through held session
concealment, source change, identity change and revocation. A build and focused browser checks
precede independent actual-diff review; the complete repository matrix remains a release gate.

This establishes no Firefox/Safari/WebKit engine, physical mobile selection-handle, OS
caret-browsing, screenreader, PDF/original document text-layer, extraction-fidelity or legal-quality
acceptance. Those remain separate goal lanes. Built, Vite and forwarded are three application
surfaces in the same Chromium engine. A forced-absent API proves the compatibility branch on that
engine, not acceptance on an actual older browser.

Sources: [W3C CSS Custom Highlight Working Draft](https://www.w3.org/TR/css-highlight-api-1/),
[MDN API and capability overview](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API),
[MDN Highlight semantics](https://developer.mozilla.org/en-US/docs/Web/API/Highlight),
[W3C Selection API Working Draft](https://www.w3.org/TR/selection-api/),
[Chrome caret browsing](https://support.google.com/accessibility/answer/10129654?hl=en).
