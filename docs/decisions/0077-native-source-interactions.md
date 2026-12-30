# ADR 0077: Native source interactions

Status: implementation and exact-source verification in progress.

The frontier legal OS goal includes professional interaction quality down to native selection,
keyboard focus, source identity and recovery. The independent Sol/Astra council research used the
same built UI and synthetic sources at four viewport sizes, rendered original proposals, and
requested fresh reviews after concrete corrections. The reviewed UI is byte-identical between the
approved main release `29d5de5` and the research snapshot `b800339`. Research and private failure
evidence remain separate from product implementation and release acceptance.

Two actual built-Chromium observations motivate this slice: dragging text inside a Search result's
button formed no native range and opened the source; ArrowRight did not change the responsive
Text/Evidence tabs, which lacked associated panels and active-tab keyboard entry. These observations
do not establish every browser or assistive-technology behavior.

## Search preview and explicit opening

A passage preview is ordinary readable, selectable text. Opening its source is a separate native
button with the existing exact-hit identity and accessible name. Dragging or copying the preview
does not open or fetch the source, submit evidence, change the query or navigate. A clipped preview
can be expanded without opening the source, retaining the same literal text node. Ordinary identity
metadata and the exact span remain inspectable. A preview selection does not become saved canonical
evidence.

Explicit pointer, Enter and Space activation retain the existing current-authority read, generation
fencing, exact original/extraction/span checks, and Search-return ownership. The change does not
widen source eligibility, enable PDF intake, or create model context from a clipped preview.

## Persistent identity and responsive views

The existing non-scrolling reader toolbar carries the exact filename. Long names may be visually
bounded, while their full text remains accessible and inspectable in Source details. The source
paper remains a single unchanged canonical text surface under its existing scroll owner.

At widths through 1280px, Text/Evidence are exclusive tabs with unique tab/panel associations,
selected-tab-only keyboard entry, and unmodified Left/Right/Home/End navigation on the tab buttons.
Native Tab leaves the widget for the visible content. Source text's ordinary keyboard, selection,
Copy and Shift behavior is unaffected. Wider layouts retain a disclosure and two ordinary panes;
they do not falsely expose both visible panes as an exclusive tab pattern.

Toolbar, optional Details/notes and tabs occupy ordinary layout flow above the content row. A shared
bounded area for Details and Extraction Notes scrolls without covering the tabs or reader. The
layout uses the actual header height rather than fixed 89px/96px offsets. Evidence selected in
narrow mode opens the wider inspector and leaves it open while showing a saved passage in the
source. Narrowing while the inspector owns focus keeps its existing field visible with its native
selection and undo history, including during native text composition. An explicit wide close ends
that pane selection.

## Focus and evidence ownership

Retain the existing InputIntent provider, canonical highlight and Source-inspection continuation
owners from ADRs 0069 and 0071. A reader-local focus record can repair a current control hidden by a
breakpoint only while its exact source, connected element and input epoch remain current. Later
outside pointer, key or focus intent wins. This record is cleared synchronously on Activity,
fidelity or source cleanup; it is not a second global tracker or a retained private DOM snapshot.

The original canonical pre, native highlight/selection behavior, current-authority concealment,
reading anchors, and uncertain evidence-save/reconciliation owner remain unchanged. No automatic
evidence save or retry is introduced.

## Acceptance

Verify real native preview drags and Copy without source requests or navigation, followed by
explicit exact-source opening. Verify tab/panel associations and keyboard behavior, expanded Details
and Extraction Notes in a short window, long source names, real source scrolling, 1280/1281
transitions, an initially closed evidence inspector, backward draft selection and undo, and later
outside pointer intent even when focus lands on the page body. Preserve the existing Unicode,
native-range/fallback, authorization, stale-response, continuation and uncertain-save regressions.

The same connected cases run through controller-owned built, Vite and forwarded browser fixtures.
Exact staged source, independent actual-diff review and the applicable full check/browser gates
precede handoff. Larger Search layout changes are a separate refinement. Screen readers, physical
devices, additional engines, legal/model usefulness, Word fidelity and firm operation retain their
own acceptance gates; this increment does not replace the complete legal OS objective.
