# Web extraction fidelity: finish record

Recorded 27 October 2026. **Visual disposition: SHIP for the top comparison and scrolled upper scope
form at 1440px, 768px and 390px.** A fresh independent reviewer viewed all six PNGs and returned a
five-section SHIP review with no material findings. This is a bounded visual disposition, not a
release, authorization, legal-acceptance or complete DOCX-fidelity verdict.

## Evidence reviewed

The local evidence lives in `apps/web/.impeccable/review`:

| Viewport  | Comparison               | Upper scope form   |
| --------- | ------------------------ | ------------------ |
| 1440×1000 | `desktop-comparison.png` | `desktop-form.png` |
| 768×1000  | `tablet-comparison.png`  | `tablet-form.png`  |
| 390×1000  | `mobile-comparison.png`  | `mobile-form.png`  |

The comparison captures show the existing matter/source context, approximation limits,
exact-original download and the beginning of the preview. Desktop also shows extracted text beside
the preview; tablet and phone show the Original preview / Extracted text controls. The scrolled
captures show the transition through notes and collapsed provenance into the upper scope form. They
do not show the entire form. All visible records are synthetic fixtures; these ignored local PNGs
are review evidence, not shipped assets.

The documenter also opened all six captures and compared the implementation with root `DESIGN.md`,
`PRODUCT.md`, the incumbent CSS tokens and the preserved design sidecar. No approved composition
image was supplied. The review therefore checks an ordinary extension of achromatic-ledger, seed
496707782, against the incumbent system and `extraction-fidelity-brief.md`.

## Incumbent comparison and findings

The extension preserves the neutral chrome, white work surface, quiet structural rules, near-black
actions and restrained green selection. Public Sans carries interface text; Source Serif 4 retains
its existing extracted-text role. Shared controls keep their corner and focus treatment. There are
no new shadows, decorative imagery or visual identity changes.

Desktop gives the two documents parallel columns inside the existing source workspace. Tablet and
phone use one comparison pane at a time, keeping the document region usable. The scope form keeps
labels next to their fields, uses paired fields where space permits and stacks them on phone. The
reviewer found no material hierarchy, density or responsive-composition issue in the captured scope.

The mechanical detector reported two font-size advisories in `fidelity.css`: the 18px form/history
heading and 16px phone form inputs. The reviewer accepted those choices for this extension. The
history heading shares the same rule, but history itself was not visually accepted. These local
choices do not revise the root design-system contract.

Fit width deliberately shows a page overview with small original-document text. The preview offers
100%, 150% and 200% controls for closer inspection. The captured default overview was accepted;
visual acceptance does not extend to those zoomed states or their interaction. Separate functional
tests cover zoom behavior.

## Inspection limitations

The detector output at `/tmp/olw-web-fidelity-design-detect.json` contains only the two font
advisories above. Taste source lint reported 0 FAIL and 1 WARN. Its SHA-related warning concerns
`padStart` in hexadecimal digest construction, not a visual color token.

The stock Taste `inspect.mjs` CLI cannot authenticate this workflow and was not run. This record
does not claim a passing stock inspector, a clean live inspector report or instrumented browser
inspection. Screenshot review and source checks are the visual evidence available here.

## Acceptance and verification boundary

The screenshot acceptance covers only the top comparison and scrolled upper scope form. Comparison
checklists, discrepancy editing, attestations, empty or populated history, loading, denial, renderer
failure, validation, uncertain-save recovery, expanded identities and zoom interaction remain
outside visual acceptance. Their implemented states are inventoried in the extension brief; source
review is not a substitute for viewing them.

Functional browser, integration and repository checks have a separate engineering delivery record.
The isolated browser suite passed 63 cases (48 source/manual and 15 assessment) with retries
disabled, and the fresh PostgreSQL/HTTP suite passed 133 results with none skipped. Repository
checks passed 157 compiled Node tests, 71 script results, 13 web unit tests, 12 Python extraction
tests and 64 schemas. These results are engineering evidence; the visual disposition does not
establish authorization correctness, parser completeness, legal correctness or production readiness.

## Preserved system and remaining scope

Root `DESIGN.md` and `apps/web/.impeccable/design.json` are preserved. The pre-existing sidecar is
stale/incomplete, including an empty component list; it was reported and not repaired within this
extension. No new raster assets ship. This documentation pass changes only the extension brief and
this finish record; it does not change source code, shared tokens or the incumbent design records.
