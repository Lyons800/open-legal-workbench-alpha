# Matter Assistant surface

Operate extension for the confirmed selected-source question → inspect citations → explicitly save
and revise a note workflow. The user authorized this scope and the existing design system; no new
visual world, approved pixel mockup or conversational-context capability is inferred. This brief
records the implementation/verification checkpoint. PRODUCT.md owns product truth and DESIGN.md
retains the existing cool-neutral world, local Public Sans and Source Serif for literal source text.

## Direction contract

THESIS: Keep a legal question, its exact evidence and revisable human work connected in one matter
workspace. The immutable machine answer is distinct from an edited note and its version history.

OWN-WORLD: Existing quiet 240px firm rail, compact matter identity, native controls, neutral lists,
restrained focus/selection, and Source Serif only for literal source text. No new palette, typeface,
illustration, decorative metric or animation dependency.

STORY: Select explicit extraction versions, inspect processing, ask one independent question, follow
saved progress, inspect matched passages, then edit and save a note. Reopen/revise it without losing
the original result, source restrictions or old versions. Manual notes remain available when model
execution is disabled.

FIRST VIEWPORT: Assistant heading/actions above a 240px Requests/Saved notes ledger and fluid work
pane. An exact citation source is adjacent on wide screens; narrow screens show a single selected
pane with explicit Back. Primary actions belong to the question/result/note they affect. Technical
provenance is inspectable without becoming the main reading surface.

FORM: Inherited matter ledger/inspector extension, code-led under the existing design authority. No
new-world seed or approved comp applies. Repeated keyboard navigation is immediate, focus
restoration waits for the authorized current DOM, and motion inherits reduced-motion handling.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the
verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Quality bar and evidence

At 1440/820/390px, the active request, answer, citation source, note draft and saved note remain
legible and operable; sources retain exact Unicode. The distinction between a literal matched
quotation and legal support remains explicit. Later edits do not claim newly validated citations.

Browser regressions own uncertain writes, dirty drafts, access eviction, wrong/late identities,
cancellation, processor consent and version conflicts. Actual synthetic captures supplement those
assertions. Fresh rendered review owns material visual findings; screenshots do not certify full
accessibility or legal usefulness. The new surface uses no shipping raster assets.

The detector runs once for this extension. Final source/CI evidence is recorded in the draft PR and
delivery record rather than claimed in advance here. This ordinary extension preserves DESIGN.md and
its token sidecar; later documentation may record the surface without replacing the system.

## Implemented surface patterns

The surface inherits the normative colors, typography, focus ring, controls and motion from
`DESIGN.md`, `apps/web/src/styles.css` and the shared UI primitives. Its white work region uses the
existing paper tone for quotations, processor disclosure, original-answer provenance and the exact
source reader. Selection uses the existing neutral wash. Ledger rows and notices have the existing
6px corners; there are no new shadows, color tokens, fonts or raster assets. Interface text, answers
and editable notes remain Public Sans; only literal quotations and extracted source use Source Serif
4, preserving whitespace and code points. Source reading is 15px/1.85 with a 72ch maximum,
increasing to 16px/1.9 at 760px and below.

Without a source open, the desktop grid has a 240px ledger, a fluid work pane capped at 780px and a
28px gap. With a source open above 1250px, it has a 210px ledger, a work pane with a 280px minimum
and a source pane with a 300px minimum. At 1250px and below the open source hides the ledger while
retaining work and source beside each other. At 1050px and below, selected work replaces the ledger;
opening an exact source replaces the work pane. Back to assistant returns to the ledger, while Back
to work returns from the source and restores its trigger. The desktop source reader is sticky and
independently scrollable; the narrow reader follows the page. At 760px and below, fields use 16px
text and at least 44px height, disclosures have 44px targets, and ledger rows have a 64px minimum.
Shared buttons retain their existing 700px phone breakpoint and 44px targets.

Citations and the exact source pane share a visible source identity: a currently authorized filename
only when its complete exact source tuple matches, otherwise an abbreviated document identity. A
second line identifies the document and extraction versions. Full immutable identifiers, hashes and
the half-open UTF-8 quotation interval remain inspectable in native disclosures rather than crowding
the reading surface. The source pane labels extracted text as distinct from Word layout, and
matching a quotation never claims legal support. The same citation treatment remains inside the
saved note's separate Original answer and citations disclosure.

Native question, processor, note and version-history controls reuse shared Button and PageHeader
semantics. The primary request/save action stays beside its form. Named request states,
cancellation, unknown-outcome recovery, empty states and draft conflicts stay local to the affected
work. A saved note displays its version and save time; provenance and the original answer remain
separate from editable human work. This appendix records the extension's implementation facts; it
neither replaces the global design system nor independently certifies browser behavior,
accessibility or model/legal quality.
