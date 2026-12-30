# Ace-informed workspace design delivery

This presentation topic starts from matter Assistant head `6d44627a365e03e3d6db4d7f5cd79a349b3d112c`
in draft PR #53. The [plan](plans/ace-workspace-design.md), [product brief](../PRODUCT.md),
[design system](../DESIGN.md) and [surface brief](../apps/web/.impeccable/ace-workspace-brief.md)
record the selected direction. The topic PR owns the final source commit and exact-head CI results.

## Delivered presentation

The user explicitly selected Ace Design's [Lightbound](https://acedesign.io/work/lightbound) and
[Langdock](https://acedesign.io/work/langdock) workspaces. Public portfolio screens establish the
reference direction, not authenticated product behavior or an approved pixel composition.

A compact labelled firm/matter rail now sits beside one inset white working frame. Near-neutral
surfaces, quiet selected rows, fine seams and compact contextual headers carry through matters,
sources, reviews, tables, Assistant, saved notes, Library and personal tasks. The source count moves
into the file-list heading, removing a repeated strip and giving the reader more vertical space. The
phone workspace becomes flush while preserving its existing labelled pane transitions and navigation
drawer.

This scope changes shared CSS and presentation markup in App.tsx and the table batch header. Source
text, exact-version links, citations, authorization, human decisions, operation recovery and durable
execution retain their existing implementation. It introduces no dependency, database migration,
contract change, remote font, raster asset, competitor branding or simulated capability. Public Sans
and Source Serif remain locally shipped. DESIGN.md and the schema-2 design sidecar record the actual
system.

## Review and evidence

An independent actual-diff review found no material source, focus, responsive or disclosure
regression. A fresh rendered finish reviewer opened all 22 required PNGs, all nine supplied visual
references and four before captures. The final verdict was **Ship within the presentation scope**,
with no requested UI correction or recapture, subject to documentation and passing final checks.

The initial 22-capture checkpoint has built-index SHA-256
`5aa30ba433bf26915b590347136407d1dcc0c01b1a1827681f3a87e5f8089afc`. The ignored capture manifest
records viewport dimensions and individual PNG digests. Actual owned synthetic fixtures cover
sources at 1440/820/390, reviews at 1440/390, overview at 1440, matters at 1440/390, tables at
1440/768/390, Assistant source inspection at 1440/820/390, and saved notes, Library, personal tasks
and empty sources at 1440/390 pixels. Screenshots and reference images are review evidence rather
than shipping assets. No shipping raster requires additional provenance.

The single scoped detector run returned ten advisory findings concerning documentation coverage of
existing colors, type sizes and radius roles. These were passed to the independent documenter; they
are not evidence of a rendered defect. A bounded contrast check retained the control-border token:
essential white field boundaries exceed 3:1, while secondary buttons on tinted surfaces remain
identifiable by their strong labels and icons. This is not a whole-product accessibility
certification. Static screenshots do not establish interactions or legal quality.

## Verification record

`pnpm check` passed formatting, types, lint, dependency boundaries, generated contracts, production
build and 569 tests: 291 server/contract, 161 tooling, 89 web and 28 parser tests. No threshold was
disabled or increased. The inherited Vite chunk-size advisory remains.

Complete isolated browser results and final-head CI belong to the topic PR. Never treat a pending
job as a pass. Focused owned-fixture capture runs passed for source/review navigation, tables,
Assistant/source/note inspection, Library and personal tasks. The persistent local preview passed
sign-in → existing matter → Assistant → manual editor at 1440/820/390 with no application-data
mutation, external provider call or page error. The development database was not reseeded.

The initial presentation head `79035439a68063315ce64f704808aca9cf548dfe` passed all 423 local
browser scenarios across twelve reports, with no retries, failures, flaky results or skips. Its
first hosted assessment job nevertheless exposed a real pointer race: completing the initial empty
batch-history read removed a paragraph above the grid between pointer down and pointer up. The
40.796875px shift moved the target cell out from under the pointer and lost the click.

A separate correction places the checking status in the existing one-line batch heading. Its full
text remains available to assistive technology while visual overflow truncates within the row.
Completing an empty-history read no longer changes the cell geometry or reserves an empty strip. A
deterministic regression holds the real empty read across pointer down/up at 1440/820/390, checks
unchanged bounds and verifies the intended exact-source inspector opens. It failed on the old build
with the measured shift and passed on the corrected build, without retries, forced clicks, invented
responses or timeout increases. Populated batch history remains actual content; this is not a
guarantee against every possible layout shift.

The corrected build passed `pnpm check` again and the existing populated-table keyboard/responsive
scenario. Six fresh affected captures cover loaded tables at 1440/768/390 and held checking at
1440/820/390. Their separate manifest records built-index SHA-256
`9d0e7dd18d14f6c5153891df317127d58b1e68de989861911ab3f757117305be`; the earlier 22 captures retain
their own checkpoint identity. The same independent rendered reviewer opened all six and issued
**Ship** with no further corrections; independent source review found no blockers in the fix or
regression. The new testcase runs in both assessment surfaces, bringing the complete browser matrix
to 425 scenarios. The refreshed 100-scenario assessment cohort and final-head CI outcomes belong to
the topic PR.

No persistence, identity or authorization implementation changed in this presentation topic. The
preceding Assistant delivery retains its own integration, release and recovery evidence; CI checks
this topic's source separately. Live-provider/legal evaluation, native Word acceptance, artifact
approval, actual firm IdP/TLS installation and independent encrypted backup custody keep their
existing gates.
