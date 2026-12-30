# Workspace redesign brief

## Authority and scope

The user explicitly requested a substantial Linear/Legora-informed UX pass and confirmed that all
workflows should receive the same level of care. This authorizes the replacement visual direction
and its durable documentation. The implementation is an original interface developed in code against
existing workflows and actual rendered screens. There was no approved pixel mockup; neither this
brief nor the implementation claims one.

This refresh supersedes the earlier warm achromatic-ledger colors and shell proportions. It retains
the product's source-led model, locally shipped Public Sans and Source Serif 4, exact-version
contracts and permission boundaries. `DESIGN.md` records the current tokens and reusable rules;
`design.json` extends those tokens with development-only previews and metadata. Earlier surface
briefs remain historical records of their slices rather than authority for the replacement palette.

## Reference research

- [Linear's 2026 refresh](https://linear.app/now/behind-the-latest-design-refresh) informs quiet
  navigation, consistent header/action placement and a restrained hierarchy of borders and icons.
- [Linear's 2024 redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) informs the
  relationship between persistent global context, local work and readable information density.
- [Legora Tabular Review](https://legora.com/product/tabular-review) informs a table-first working
  area with cell inspection and nearby source evidence.
- [Legora's connected workspace](https://legora.com/product/aos) informs continuity between work and
  its context, without turning advertised vendor capabilities into claims about this implementation.
- [Legora Editor](https://legora.com/product/editor) is a continuity reference for future document
  work, not evidence that this platform ships its Word/editor/export capabilities.
- [Linear search](https://linear.app/docs/search) and
  [selection](https://linear.app/docs/select-issues) distinguish local filtering and explicit
  selection from workspace search and command systems. This slice retains real local filters; it
  does not add a decorative global search, command palette or bulk-save capability.

Public product pages describe vendor presentation and claims, not audited task quality. Downloaded
reference images and local comparison captures remain ignored development artifacts; they are not
redistributed as product assets.

## Visual and interaction direction

A 240px quiet rail establishes global context. A compact matter heading and one visible matter
section navigation lead into the working surface. Cool neutral ground, white surfaces and a subtle
reading sheet replace the warmer green-led palette. Near-black primary actions and neutral selection
reduce visual noise while named positive, warning and error states retain their meaning.

Shared page headers, native button variants and labelled search fields establish consistent action
placement. Directory rows become compact and legible; Library and Tasks use a common ledger and
inspector relationship. Tables keep question context and exact source close to the selected cell.
Source Serif retains its single semantic role: literal source text and quotations.

### Emil review: Before / After / Why

| Before                                                                                    | After                                                                                              | Why                                                                                     |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Matter heading, duplicate section bars and local headings consumed several stacked bands. | Compact matter identity; desktop sections in the rail, compact local sections when the rail folds. | Bring the work into view and keep one understandable navigation hierarchy.              |
| Directories and Overview used larger, uneven spacing and competing headings.              | Consistent page headers, aligned metadata and dense ledger rows.                                   | Improve scanning without discarding source identity or full accessible names.           |
| Repeated button and search markup drifted between workspaces.                             | Shared native Button, PageHeader and SearchField primitives.                                       | Keep keyboard behavior, pending guards, focus and responsive targets consistent.        |
| Warm selection and stronger framing competed with the document.                           | Quiet cool-neutral surfaces, softer structural rules and distinct control boundaries.              | Make selection clear while preserving the source as the primary reading surface.        |
| Table context occupied substantial vertical space before the ledger.                      | Compact context heading, consistent actions and the existing paired cell/source inspector.         | Show more meaningful work without collapsing provenance or assistance boundaries.       |
| Pointer feedback and focus could be treated as one visual state.                          | Brief pointer press feedback excludes keyboard-visible focus; reduced motion disables transforms.  | Make feedback responsive while keeping keyboard position stable and motion optional.    |
| Independent pane layouts required different mental models on narrow screens.              | Ledger-to-inspector transitions with explicit Back actions, preserving each workflow's state.      | Fit the task to the viewport without hiding access to the source or inventing gestures. |

## Workflow map and retained authority

| Area                                            | Presentation change                                                     | Retained behavior                                                                                                            |
| ----------------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Global shell and matter context                 | Quiet rail, nested matter sections, compact header, folded drawer.      | Native destinations, URL/history behavior, dirty-state guards and inert main during modal navigation.                        |
| Matters and Overview                            | Consistent title/actions, aligned compact rows, real local filtering.   | Matter creation, existing source/review activity and current matter authorization.                                           |
| My work and matter Tasks                        | Dense queue and coherent detail inspector.                              | Saved task progress, immutable subjects, source access, revision checks and uncertain-write recovery.                        |
| Library and firm criteria                       | Shared ledger/inspector, clearer publication/adoption context.          | Original source restrictions, publisher capability, withdrawal and exact-version adoption.                                   |
| Files and source reader                         | Neutral context and consistent control hierarchy.                       | Exact text, extraction warnings, literal quotations and authorization eviction.                                              |
| Review tables                                   | Compact table context, paired cell/source work and responsive Back.     | Cell revisions, evidence, independent human answer saves and review decisions.                                               |
| Assistance                                      | Consistent inline request, selection, progress and inspection controls. | Explicit processor disclosure, exact binding, unknown outcomes, no reserved execution budget and no automatic answer writes. |
| Fidelity, assessments, proposals and candidates | Shared tokens and calmer local framing.                                 | Existing state machines, permission checks, version binding and separate human-review gates.                                 |

## State, accessibility and responsive matrix

- Inspect populated, empty, loading, processing, forbidden and failed regions; failure recovery must
  remain next to the affected work. Unknown writes retain their operation and recovery action.
- Preserve native labels and roles, usable focus order and visible focus. SearchField has one outer
  keyboard ring; its inner input does not draw a second ring.
- Full names remain in accessible text even where navigation ellipsizes. Questions, filenames,
  hashes and version identities wrap in inspectors. Source text retains exact whitespace and code
  points; long table data scrolls locally rather than widening the page.
- At 1440px, inspect the persistent rail and paired working panes. At 820px, inspect the folded
  shell, local matter sections and inspector transitions. At 390px, inspect wrapping, explicit Back,
  source access and controls with at least 44px touch targets.
- Check the 1050px Tasks/Library pane transition and 1100px shell/table transition on both sides.
  Source evidence tabs change at 1280px; the source workspace expands its fixed panes at 1600px.
- Check keyboard interaction and reduced motion. Press transforms exclude `:focus-visible`, and
  reduced motion disables animations, transitions and smooth scrolling.
- Check dirty manual drafts, unresolved writes, revoked access, stale results and partial batch
  outcomes. Empty batch history is omitted until a batch exists; inspected child identity remains
  exact across navigation and reload.

## Implementation ownership

The shell/directory work owns App, MattersHome, MatterHome and workspace CSS. The task/Library work
owns TaskWorkspace, LibraryWorkspace, FirmCriteriaWorkspace and their local styles. The integrating
owner owns global semantic tokens, shared primitives and review/table/source styles. Browser
regression and capture work has a separate owner. Reviewers inspect actual diffs and rendered output
across those boundaries; no new dependency, backend contract or model authority is introduced by
this presentation refresh.

## Verification record and limits

The source quality gate passed 549 tests (279 server/contracts, 160 tooling, 82 web model and 28
parser). A focused nine-case built pass includes the two finishing review fixes and task-list focus
restoration, including the 1050/1051px pane boundary. The broader browser cohorts and finishing
verdict remained in progress at this source checkpoint. The integrating owner records final browser
results, the single final detector report and CI status in the PR; this document does not claim
those pending checks passed.

Rendered evidence is collected under ignored `.artifacts/platform-workspace`,
`.artifacts/legal-work-tasks`, `.artifacts/images/library`, `.artifacts/images/firm-library`,
`.artifacts/review-tables-design` and `.artifacts/workspace-redesign/current`. Development captures
are evidence for the tested states and viewports, not general accessibility certification or proof
of legal usefulness. This refresh does not establish native Word acceptance, approve an artifact,
complete firm IdP/TLS acceptance or make a production-readiness claim.
