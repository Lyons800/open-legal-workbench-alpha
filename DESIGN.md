---
name: Open Legal Workbench
description: A calm, source-led workspace for exact and inspectable legal work.
colors:
  ground: '#f6f6f4'
  surface: '#ffffff'
  paper: '#fafaf9'
  raised: '#eeeeeb'
  border: '#e5e5e1'
  rule: '#efefec'
  control: '#92928c'
  text: '#292a27'
  muted: '#676963'
  primary: '#242522'
  primary-hover: '#3d3e38'
  selection: '#eaeae6'
  selection-ink: '#292a27'
  positive: '#356448'
  negative: '#a13d40'
  focus: '#526b64'
  hover: '#f0f0ed'
  active: '#e8e8e3'
  warning: '#785619'
  warning-surface: '#fbf6e9'
  danger-hover: '#fbf0f0'
  dialog-scrim: '#20221933'
  navigation-scrim: '#20242e55'
typography:
  title:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '20px'
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: '-0.025em'
  body:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '14px'
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '13px'
    fontWeight: 500
    lineHeight: 1.3
  metadata:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '11px'
    fontWeight: 400
    lineHeight: 1.5
  small:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '12px'
    fontWeight: 400
    lineHeight: 1.5
  mobile-body:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '16px'
    fontWeight: 400
    lineHeight: 1.5
  source:
    fontFamily: 'Source Serif 4, Georgia, serif'
    fontSize: '15px'
    fontWeight: 400
    lineHeight: 1.85
  matter-title:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '14px'
    fontWeight: 550
    lineHeight: 1.35
    letterSpacing: '-0.012em'
  matter-title-phone:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '15px'
    fontWeight: 550
    lineHeight: 1.35
    letterSpacing: '-0.012em'
  compact-heading:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '16px'
    fontWeight: 550
  review-heading:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '17px'
    fontWeight: 500
    lineHeight: 1.5
  fidelity-heading:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '18px'
    fontWeight: 550
  assessment-title:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '19px'
    fontWeight: 500
    lineHeight: 1.4
  dialog-title:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '18px'
    fontWeight: 550
    lineHeight: 1.5
    letterSpacing: '-0.02em'
  document-empty-title:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '22px'
    fontWeight: 550
    lineHeight: 1.5
    letterSpacing: '-0.02em'
  workspace-empty-title:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '24px'
    fontWeight: 550
    lineHeight: 1.5
    letterSpacing: '-0.02em'
  sign-in-title:
    fontFamily: 'Public Sans Variable, Public Sans, sans-serif'
    fontSize: '28px'
    fontWeight: 550
    lineHeight: 1.25
    letterSpacing: '-0.025em'
  source-wide:
    fontFamily: 'Source Serif 4, Georgia, serif'
    fontSize: '16px'
    fontWeight: 400
    lineHeight: 1.85
  source-phone:
    fontFamily: 'Source Serif 4, Georgia, serif'
    fontSize: '16px'
    fontWeight: 400
    lineHeight: 1.9
rounded:
  control: '7px'
  legacy-selection: '6px'
  loading-marker: '2px'
  square: '0px'
  dot: '50%'
  workspace: '12px'
  count: '4px'
  dialog: '16px'
spacing:
  '1': '4px'
  '2': '8px'
  '3': '12px'
  '4': '16px'
  '5': '20px'
  '6': '24px'
  '8': '32px'
components:
  button-primary:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.surface}'
    typography: '{typography.label}'
    rounded: '{rounded.control}'
    padding: '0 12px'
    height: '32px'
  button-secondary:
    backgroundColor: 'transparent'
    textColor: '{colors.text}'
    typography: '{typography.label}'
    rounded: '{rounded.control}'
    padding: '0 12px'
    height: '32px'
  button-ghost:
    backgroundColor: 'transparent'
    textColor: '{colors.muted}'
    typography: '{typography.label}'
    rounded: '{rounded.control}'
    padding: '0 5px'
    height: '32px'
  button-danger:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.negative}'
    typography: '{typography.label}'
    rounded: '{rounded.control}'
    padding: '0 12px'
    height: '32px'
  search-field:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
    rounded: '{rounded.control}'
    padding: '0 10px'
    height: '32px'
  navigation-current:
    backgroundColor: '{colors.selection}'
    textColor: '{colors.text}'
    rounded: '{rounded.control}'
  button-primary-hover:
    backgroundColor: '{colors.primary-hover}'
    textColor: '{colors.surface}'
  button-danger-hover:
    backgroundColor: '{colors.danger-hover}'
    textColor: '{colors.negative}'
  count-marker:
    backgroundColor: '{colors.raised}'
    textColor: '{colors.muted}'
    typography: '{typography.metadata}'
    rounded: '{rounded.count}'
    padding: '0 5px'
    height: '20px'
  working-frame:
    backgroundColor: '{colors.surface}'
    rounded: '{rounded.workspace}'
  source-passage:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.text}'
    typography: '{typography.source}'
---

# Design system: Open Legal Workbench

## Overview

**Creative North Star: "The source is the working surface."**

A slim neutral rail and compact matter context lead into one inset white working frame. Near-neutral
surfaces, fine seams and restrained actions connect matters, tasks, criteria and review tables. The
source reader gives exact text a generous white sheet beside its evidence.

This is the implemented Ace-informed direction selected by the user through the Lightbound and
Langdock portfolio workspaces. Those references establish a visual direction, not an approved pixel
comp or evidence of live competitor behavior. Existing product workflows and legal authority remain
those of Open Legal Workbench. Public Sans supplies the interface; locally shipped Source Serif 4 is
reserved for source text and quotations. Both retain their OFL licenses.

**Key Characteristics:**

- Slim neutral navigation and compact matter context around an inset white frame.
- Compact ledgers and consistent action placement.
- Generous exact-source reading beside inspectable evidence.
- Native controls, visible keyboard focus and explicit recovery states.

## Colors

The frontmatter tokens mirror `apps/web/src/styles.css`. Near-black primary actions sit within a
near-neutral ground, white working surfaces and a subtly tinted reader surround. The sheet itself is
white. Selection is a neutral wash with ordinary text ink; it does not imply a completed review or
successful outcome.

Structural rules are softer than interactive control borders. Use the stronger control token for
fields that need a visible boundary. The control token measures approximately 3.13:1 against white;
its contrast is lower on tinted surfaces. Labels and icons also identify outlined actions. This
record does not claim that every control boundary reaches 3:1 or certify blanket WCAG compliance.
Positive, negative and warning colors identify real states with accompanying words. The muted
green-grey focus color identifies keyboard position. The pale red danger-hover surface belongs only
to the existing destructive button state; scrim colors belong to modal overlays. Source content may
contain its own colors and characters without acquiring application-state meaning.

**The State Rule.** Color accompanies a named state or selection; it never establishes legal
correctness, approval or authorization.

## Typography

Public Sans is the interface face. The shared page title is 20px/600, body text 14px/400 and control
labels 13px/500. Compact matter titles use 14px/550 on desktop and 15px on phones; references and
secondary metadata use 11–12px. Context headings retain 16px; review findings and assessment
sections use 17px, fidelity headings 18px and assessment titles 19px. The create-matter dialog title
uses 18px, document empty states 22px, workspace empty states 24px and sign-in title 28px. These are
distinct roles, rather than a new universal heading scale. Labels use sentence case and figures use
tabular numerals. Exact hashes and version identifiers may use the platform monospace stack inside
provenance details.

Source Serif 4 has one job: extracted source text and literal quotations. Its reading treatment is
15px with 1.85 line height on desktop, 16px at 1600px and above, and 16px with 1.9 line height on
phones, with a maximum measure of 72ch. Evidence quotations retain their denser contextual sizes
(the passage draft is 14px/1.75 on desktop and 16px on phones). Long identifiers wrap within their
inspector; ellipsis in navigation must retain the full accessible text and an inspectable full
value.

**The Exact Text Rule.** Preserve whitespace and code points. Typographic substitutions must never
change an extraction or quotation.

## Layout

The desktop shell uses a 240px global rail. The white working frame has an 8px top, right and bottom
inset, a 1px neutral border and 12px corners; its left edge meets the rail. The compact matter
header has a 50px minimum height and 8px 24px padding. Reference, jurisdiction and creation time sit
inside the Matter details popover rather than a permanent second line. Firm navigation and nested
current-matter navigation are distinct. The matter sections appear in the desktop rail; a compact
local section bar replaces them when the rail folds. The open modal drawer makes the main content
inert, so duplicate section navigation is not simultaneously available to assistive technology.

The rail shows six recent matters as single-line rows; Search opens an authorized local matter
picker with Cmd/Ctrl+K. Create new remains the prominent entry point. Menus and popovers use shared
12px corners and one overlay shadow (`0 8px 28px #2022191a, 0 1px 4px #2022190d`). The native
create-matter dialog uses 16px corners and returns focus to its entry point. Radix-backed wrappers
follow shadcn composition, render inside their authorization owner, and retain the strict CSP.

Matters and personal-task directory rows are 64px; Overview source rows are 60px and processing rows
56px. Consistent columns, quiet rules and short contextual headers keep actual work near the top of
the viewport. Shared spacing follows the frontmatter's 4px-based scale. Phone controls are at least
44px tall, including controls whose desktop compact variant is 28px.

At 1440px the source workspace has a 240px global rail, 240px source list and flexible reader. The
optional evidence inspector uses 300px when open; ordinary reading starts without it. Selecting text
opens the inspector, and recovered passages or uncertain saves start with it open. Closing preserves
the draft and returns focus; closing is disabled while saving or reconciling an uncertain save. At
1600px and above, evidence uses 320px. At 1280px and below, evidence moves behind Text/Evidence tabs
(701–1280px uses a 200px source list, with the 1100px rail-collapse rule restoring 220px). At 1100px
and below, the global rail becomes a 260px modal navigation drawer beneath a 52px mobile header; the
frame keeps an 8px inset on all sides. At 700px and below, the more specific
`.app-shell .main-workspace` rule makes the frame flush: zero margin, border and radius, with height
`calc(100dvh - 52px)`. The matter header becomes at least 64px with 8px 16px padding. Choosing a
source pushes from the list into its reader; an explicit Source files Back action returns to the
list.

Tasks and Library pair a ledger with an inspector on desktop. At 1050px and below the selected
inspector replaces its ledger and provides Back. Review tables pair the document/question ledger
with the selected cell inspector; at 1100px and below those regions stack, and on phones a selected
cell replaces the ledger with an explicit Back action. Where source and authoring are paired, the
bounded source reader stays available while the longer authoring region scrolls. Local table
scrolling accommodates wide data; the page itself must not scroll horizontally.

## Elevation & Depth

Resting surfaces are flat. Tone, spacing and thin rules establish hierarchy. The create-matter modal
retains the soft shadow `0 12px 48px #20221926`; modal navigation uses a scrim. Do not add floating
cards or decorative shadows to ledgers, sources or inspector sections.

Control background and border changes use 120ms transitions; pointer press feedback uses a subtle
0.98 scale over 100ms with the shared ease-out curve. Press transforms exclude keyboard-visible
focus. Other existing disclosure and control transitions remain short. Reduced-motion preferences
disable animations, transitions, press transforms and smooth scrolling. There are no decorative
entrance animations.

## Shapes

Shared controls, rail selections and the source sheet use restrained 7px corners; the enclosing
working frame uses 12px. Count and disposition markers use 4px, loading bars 2px and the modal 10px.
Existing assessment-history and proposal controls retain their contextual 6px corners. Ledger rows
and the phone frame use square edges; status and selection dots remain circular. Small outlined
icons support labels, without decorative icon containers. Structural rules use the softer border
tokens; input boundaries use the control token. Do not turn status text or every metadata item into
a pill.

## Components

### Shared controls and headers

`Button` retains native button semantics and defaults to `type="button"`. Primary, secondary, ghost
and danger variants share a 32px desktop minimum height; busy state disables the button and sets
`aria-busy`. Compact buttons use 28px on desktop and expand to the phone touch target.

`PageHeader` groups a real h1 or h2, optional description and metadata, and contextual actions. It
wraps on small screens. `SearchField` is a labelled native text input for the existing local list
filter. Its visible keyboard ring belongs to the outer field, with no duplicate inner ring. It does
not advertise a global search or command system.

Focus uses a 2px outline with a 3px offset. Native links, checkboxes, disclosures and form fields
retain their existing keyboard behavior. Modal dialogs and drawers restore focus when closed.
Disabled controls retain their actual permission, pending-write and processing guards. Phone Library
filters stack at full width so both the query and matter scope remain readable.

### Navigation, ledgers and inspectors

The rail contains implemented destinations and actual accessible matters. Current-matter sections
remain nested under the full matter identity. The matter header leads with title, reference and
jurisdiction; actions belong beside the relevant work rather than a decorative command area.
Directories use the same hierarchy for name, supporting metadata and action across Matters, My work
and Library. Empty, loading and error states remain local to the affected region.

Overview exposes real source and review activity. Library separates matter-owned criteria discovery
from governed firm publication and exact-version adoption. Task inspectors preserve saved progress,
source access and revision-bound recovery. Long names, questions and identities wrap within their
working area without hiding access to the source.

### Sources and review work

The Source files heading contains the actual source count beside its title and the supported file
types at the opposite edge; there is no duplicate list toolbar. The source list shows real filenames
and processing states. A selected source uses the paper background and structural border, while
hover uses the raised surface. The reader has a paper-toned scrolling surround and a white sheet
with 7px corners, at most 880px wide, with 36px 40px 28px desktop padding. The sheet becomes 22px
20px on phones; the reader surround uses 14px 12px 20px padding there. Extracted text makes no claim
to preserve Word layout. Source details expose actual extraction provenance and immutable
identifiers. A compact extraction-notes strip opens a bounded list and has a close action that
returns focus to its toggle. A short material limitation remains visible when collapsed, including
tracked-change treatment when present. Files and Assistant readers share this disclosure; exact
parser codes remain in provenance. Compare original opens the existing fidelity workspace. Native
text selection and the literal quotation locator lead back to the exact passage. Authorization
failures evict retained source content before current access is rechecked.

Fidelity reviews, assessments, edit proposals and candidate inspection retain distinct source,
version and human-review boundaries. Visual continuity does not approve an artifact, certify Word
acceptance or enable export that has not passed its gates.

### Table assistance and human saves

The Assistant starts with one centered composer. A single toolbar opens Documents and Processor
popovers; scope limits, exact versions and processor disclosures remain inspectable there. History
is closed by default and opens a right panel with Requests and Saved notes. The secondary New note
and Refresh actions live in More actions. A selected request pairs its question with a readable
answer and a separate composer for another independent question. No implied conversation memory is
sent. Citation version labels open on demand, while full source bindings remain available.
Exact-source inspection avoids repeating the same version identity above its full provenance
disclosure. Unknown outcomes retain their explicit reconciliation controls.

When assistance is disabled with no saved activity, a compact region keeps the unavailable status
and question/version disclosure above the manual answer. Pending commands, errors, notices, results
and historical requests retain their full inspection and recovery controls.

Assistance stays inline in the cell inspector. Exact question/version details and processor
disclosure precede the request action. Durable request states are reported in words, including
unknown outcomes, without invented percentages. A suggestion, an edited saved human answer and a
human review decision remain visibly distinct.

Quoted evidence uses the source face and Show in source action. Review suggestion for saving opens a
separate form for the value and the reviewer's rationale. Saving the reviewed answer does not record
a review decision. Stale results remain inspectable with saving disabled. An unconfirmed write
retains the exact operation, blocks competing changes and offers Retry same request.

Native checkboxes select up to eight explicit cells for assistance. Confirmation freezes exact
source/question identities and cell revisions. Admission is all-or-nothing; admitted children can
then finish, fail or be cancelled independently. Admission does not promise execution or reserve a
budget. Counts and partial outcomes come from durable child requests; unknown outcomes retain their
own explanation. Inspect opens the exact child in the existing cell inspector. History appears when
a batch exists. Cancellation remains explicit and subject to the current requester policy. Each
reviewed answer is still edited and saved individually; batch assistance does not bulk-save answers.
Unsaved drafts, unresolved writes and changed access retain their competing-action guards.

The batch-checking status sits beside the Selected-cell assistance heading in one flex row. Its
muted 11px text stays on one line and ellipsizes visually while retaining the full status text in
the DOM. The introduction flexes with `min-width: 0` and `max-width: 100%`; the heading does not
shrink. Completing an empty saved-batch read clears the inline status without removing an extra
strip or shifting the table beneath a pointer. Populated batch history remains real content and may
change the layout.

## Do's and Don'ts

- Do compose around real matters, sources, passages and persisted work.
- Do keep source identity, exact versions and current authorization visible in behavior.
- Do keep empty, loading, processing, error and unknown states beside the affected work.
- Do preserve exact source text and label extraction limitations plainly.
- Do distinguish a suggestion, a deliberately saved human answer and a human review decision.
- Do keep fonts and interface assets locally deployable.
- Don't invent metrics, integrations, provider activity or enabled capabilities.
- Don't use visual polish to imply legal correctness, Word acceptance or artifact approval.
- Don't discard a dirty draft or rerun an uncertain operation to make the interface look settled.
- Don't add decorative motion or hide keyboard focus.

The development-only design contract and inspection evidence live under `apps/web/.impeccable`. They
are denied by the Vite file server and excluded from the production bundle. The current surface
brief records reference provenance and verification limits; it does not certify deployment or
legal-quality readiness.
