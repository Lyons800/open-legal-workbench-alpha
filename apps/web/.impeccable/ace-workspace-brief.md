# Ace-informed working surfaces

Mode: Operate. The user explicitly requested Ace Design's UI work as the new reference for the
existing legal workspace. They explicitly confirmed “Lightbound + Langdock workspaces” in the
reference-selection reply. Those public portfolio screens pin the visual world; this is an approved
reference direction, not an approved pixel comp. The existing lawful product name, data, source
semantics, supported actions and self-hosted assets remain authoritative.

## Direction contract

THESIS: One continuous working canvas connects a matter, its documents and the evidence beside them.
The actual document is immediately readable; navigation and technical apparatus recede.

OWN-WORLD: Ace's light product grammar: near-neutral grey navigation, an inset white workspace, fine
neutral seams, compact outlined controls, restrained rounded selections and near-black actions. Keep
locally shipped Public Sans and source-only Source Serif; no decorative or remote assets.

STORY: Recognize the matter, open the exact document, read/select a passage and inspect its
evidence. The same frame carries review tables, Assistant notes, Library and tasks without changing
their authority, drafts, operation recovery or exact links.

FIRST VIEWPORT: A slim labelled firm/matter rail beside a softly framed white work area. Compact
matter identity and contextual action sit above the source list, generous document reader and
evidence inspector. Lists and details share aligned headers and quiet selections. On phones the
existing one-pane flow, labelled Back, modal navigation and 44px controls retain priority.

FORM: User-pinned Ace product workspace; code-led. Source/document pairing is the third structural
candidate and the chosen first surface. The direction seed is seed:6bc9706da466289c. Public
portfolio screens are critique references only; no competitor screenshot is a shipping UI or
approved comp.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the
verdict, DESIGN.md, and every shipping raster carrying its provenance

## Reference authority and limits

Primary references: https://acedesign.io/work/lightbound and https://acedesign.io/work/langdock,
inspected 3 November 2026. Lightbound's navigation, document and skills screens establish the light
shell, whitespace and control hierarchy. Langdock's model/detail screens reinforce the quiet
breadcrumb and inspector vocabulary. Use the legible full-resolution reference captures; several
initial animated portfolio captures were incomplete and replaced before analysis.

The request settles the reference style. It does not authorize importing Ace/client logos, project
copy, mock company data, commercial claims, integrations or actions absent from this implementation.
The public images do not establish live interactions or accessibility. No pixel-comp approval is
claimed. PRODUCT.md records the new preference; the documenter captures actual final tokens in
DESIGN.md and its sidecar after independent rendered review.

## Verification

Owned synthetic source/review fixtures supply before/after captures, never client documents. Inspect
1440/820/390 plus the existing 1050/1100 collapse boundaries and document/keyboard zoom. Preserve
literal Unicode and readable warnings. Run the complete built-CSP/Vite/forwarded browser suite and
quality gate, then independently review actual source changes and fresh responsive captures.

## Implementation record — 3 November 2026

The selected direction is implemented through the existing shared tokens and real workspace
components. DESIGN.md and the schema-version-2 sidecar now describe the actual source styles,
including the retained contextual role variants. The references remain source direction; there is no
approved pixel comp and no imported Ace/client asset.

- The global rail is 224px. The shared white working frame has an 8px top/right/bottom inset, a
  neutral 1px border and 12px corners. When the rail folds at 1100px, the frame also gains the 8px
  left inset beneath the 52px header. At 700px and below, the more specific
  `.app-shell .main-workspace` rule sets zero margin, border and radius, with height
  `calc(100dvh - 52px)`.
- The matter header is at least 58px with 10px 24px padding; its title is 14px/550. The phone header
  is at least 64px with 8px 16px padding and a 15px title allowed two lines.
- Source files places the actual count beside its heading and DOCX/TXT support at the opposite edge.
  There is no duplicate list toolbar. The selected source has the paper background and a structural
  border. The reader uses a paper-toned surround and a white 7px-corner sheet, with exact text in
  locally shipped Source Serif 4. Interface text remains locally shipped Public Sans.
- Shared controls use 7px corners. Existing 6px assessment/proposal selections, 4px
  count/disposition markers, 2px loading bars, 10px dialogs and role-specific heading sizes remain
  deliberate contextual variants. The pale red danger-button hover and modal shadow/scrims are
  documented states rather than reasons for cosmetic UI changes.

The initial independent rendered finish reviewer inspected all 22 baseline captures in the capture
manifest and the selected reference captures, returning SHIP with no visual corrections, subject to
the documentation and final verification gate. The independent actual-diff review found no blockers.
Those reviews do not certify legal quality, deployment readiness or production authorization.

The finish review's bounded contrast follow-up retained the control token: 3.1285:1 against white,
2.9955:1 against paper, 2.8912:1 against ground and 2.6913:1 against raised. Form-field boundaries
on white meet 3:1; secondary buttons also have visible labels/icons. This is a stated contrast
limit, not a blanket control-border or WCAG certification.

### Final table correction

The final bounded change places the checking status inline beside the Selected-cell assistance h4
inside `.table-batch-title`. Muted 11px metadata uses a single line and visual ellipsis while the
full status remains in the DOM. The introduction uses `flex: 1`, `min-width: 0` and
`max-width: 100%`; the heading does not shrink. There is no additional empty status strip.
Completing an empty saved-batch read therefore preserves the heading row and the grid's pointer
target. Populated saved-batch history remains real content; this is not a claim that all
asynchronous content leaves the layout unchanged.

The previous implementation reproduced a 40.796875px grid shift. The corrected empty-history pointer
regression passes at 1440, 820 and 390px, and the populated-table capture check passes. The full
quality gate was rerun with 569 passing tests. Full browser-cohort completion is tracked by the
delivery evidence separately from this rendered review.

The initial 22-screen manifest remains the baseline build
`5aa30ba433bf26915b590347136407d1dcc0c01b1a1827681f3a87e5f8089afc`. After the bounded correction,
the same independent rendered reviewer opened all six affected table/checking captures in
`.artifacts/ace-design/pointer-fix-capture-manifest.json` and returned SHIP. Those six captures use
build `9d0e7dd18d14f6c5153891df317127d58b1e68de989861911ab3f757117305be`: populated tables at
1440/768/390px and batch-checking states at 1440/820/390px. The baseline 22 screens were not
recaptured. This final record preserves the reference, legal-quality and deployment limits above.
