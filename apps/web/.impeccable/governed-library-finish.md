# Governed Library finish record

Recorded 1 November 2026. Mode: Operate. This is a code-led extension of the incumbent
achromatic-ledger world, seed **496707782**. The user confirmed **list with version inspector** and
authorized governed publication and adoption. That establishes the workflow direction; it does not
constitute blanket approval of every visual state, legal content or release readiness.

## Preserved system and implementation

`DESIGN.md` remains the normative token source, alongside `apps/web/src/styles.css` and the
extensions in `apps/web/.impeccable/design.json`. This documentation pass preserves those files, the
incumbent tokens and the surface brief. It introduces no replacement visual world.

The reviewed implementation is `apps/web/src/library/FirmCriteriaWorkspace.tsx`,
`FirmCriteriaInspector.tsx`, `FirmCriteriaForm.tsx`, `LibraryNavigation.tsx` and `library.css`, with
the shared typed authoring fields in `apps/web/src/tables/CriteriaFields.tsx` and
`criteria-draft.ts`. Firm publication and matter criteria use those same fields.

The implementation and captures retain Public Sans, neutral surfaces, thin structural rules,
near-black actions, quiet selected rows, restrained control corners and native form controls. The
ledger and inspector remain adjacent at desktop and tablet widths. Below the Library's 760px
breakpoint, the selected inspector or editor replaces the list. Back to Library restores the
selected row's focus. The existing application shell supplies the matter drawer and phone header.
The Library breakpoint is a surface composition rule, not a rewrite of the system's source-reader
breakpoints.

The inspector leads with publication state and exact version, then authored instructions, questions,
provenance and permission. It states that adoption creates an independent matter copy and that later
publications do not change it. The editor names its starting version and publication revision,
brings its heading into view on entry, and places the permission statement and required authorship
attestation before publication. Recorded permission and authorship remain unverified statements.
Identity, digests and publication history use an explicit disclosure. Native links distinguish Firm
criteria from Matter criteria.

## Rendered review evidence

The independent finish review disposition supplied for this pass is **SHIP**, with no material
findings in its reviewed scope. All twelve PNGs below were also opened during this documentation
pass and compared with the incumbent design guidance and implementation. They show the actual built
application under its CSP with owned synthetic browser fixtures, at 1000px viewport height. They
preserve the browser's actual scroll positions.

| Surface captured                                 | 1440px                       | 768px                       | 390px                       |
| ------------------------------------------------ | ---------------------------- | --------------------------- | --------------------------- |
| Library list                                     | `library-1440.png`           | `library-768.png`           | `library-390.png`           |
| Selected exact-version inspector                 | `criteria-1440.png`          | `criteria-768.png`          | `criteria-390.png`          |
| New-version editor entry                         | `editor-1440.png`            | `editor-768.png`            | `editor-390.png`            |
| Lower permission, attestation and publish action | `editor-permission-1440.png` | `editor-permission-768.png` | `editor-permission-390.png` |

All paths are under `.artifacts/images/firm-library/`. The capture branch in
`tests/browser/firm-library.spec.ts` runs only for the built surface when
`LEGAL_BROWSER_LIBRARY_CAPTURE=1`; it captures editor entry after checking heading focus and
visibility, then scrolls the publish action into view for the lower-area capture.

Within these captures, version identity, adoption consequences and attestation limits are clear;
authored text and control labels wrap within the available width. The phone composition keeps the
working surface readable. The scrolled editor captures demonstrate access to the lower action area
rather than a full-page composite. No screenshot review approval is claimed for withdrawal, expanded
history, local-origin inspection, error, empty or recovery states. A row's withdrawn status in the
list is not a review of the withdrawal workflow's visual states.

## Recorded verification

- `.artifacts/governed-library-browser-final-capture.log` records **30 passed**: ten focused
  governed-library cases on each of built Chromium, Vite Chromium and forwarded Chromium. The cases
  cover publication/adoption/revision/withdrawal preservation, reader versus publisher authority,
  exact-request recovery, revoked authority, stale edits and reads, destination membership, and
  keyboard/responsive navigation. The navigation case asserts no horizontal overflow and focus
  restoration at 1440, 768 and 390px. This is focused functional coverage; it does not broaden the
  screenshot review to uncaptured states.
- `.artifacts/governed-library-taste-lint.log` records the app source gate result: **0 FAIL, 0
  WARN** across six files. This is a source check, not a rendered-page verdict.
- `.artifacts/governed-library-design-detector.json` contains five advisory font-size findings in
  `library.css`, for 24, 16, 20, 22 and 13px, with no primary findings. These incumbent sizes sit
  outside the sparse frontmatter typography entries; the design prose separately describes 12–13px
  labels and controls and 20–24px screen titles. The advisories are recorded, not silently repaired
  or treated as a clean detector result. No additional detector run was made here.

The stock URL inspector cannot attach to this isolated authenticated browser session and is **not
claimed passed**. The actual isolated browser captures, overflow assertions, source gates and
independent finish review supply the evidence above.

## Remaining limits

General quality checks, integration checks, native checks and CI remain pending in the task handoff
at the time this record is written; this file does not claim those gates passed. No deployment,
provider send, production-data access, professional legal approval or broad product approval follows
from the visual SHIP disposition. The synthetic fixtures establish exercised behavior and layout,
not legal quality or verified reuse rights.
