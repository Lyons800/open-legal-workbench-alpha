# Ace workspace system study

Checked 4 November 2026. This study informs the requested closer Ace direction across the legal
workspace, including navigation, dialogs, menus and the Assistant. It is a design reference and
implementation recommendation, not a report of shipped functionality or competitor usability.

## Evidence and limits

Inspected all gallery frames from the official [Lightbound](https://acedesign.io/work/lightbound),
[Langdock](https://acedesign.io/work/langdock), [Twin](https://acedesign.io/work/twin) and
[Teamloom](https://acedesign.io/work/teamloom) project pages: 16, 8, 13 and 14 frames respectively.
Read the gallery image URLs from the rendered pages, rendered all 51 remote images in Chromium
contact sheets, then inspected selected details at a 1440px viewport. Existing research had examined
four individual frames; this pass explicitly adds menus, dialogs, tool controls and sidebar states.

Private research captures are under `.artifacts/ace-workspace-system/references/`, including
`inventory.json`, four `*-gallery.png` contact sheets and ten `*-detail.png` captures. They are not
application assets or committed fixtures. The filenames below identify the official image URL, which
sometimes differs from the gallery's displayed screen number. No competitor image, logo,
illustration or source code is adopted by this study.

These are static portfolio mockups. They establish visible arrangements, selected states and
depicted controls. They do not establish actual hover delays, focus behavior, keyboard shortcuts,
animation durations, mobile breakpoints, live performance, data architecture or implemented product
capabilities. Exact fonts and CSS tokens cannot be recovered reliably from these raster frames.
Measurements below are recommended values for our interface, inferred from the proportions, not
claimed measurements of Ace source CSS.

The user-supplied Legora image was also inspected. It shows organization identity, a prominent
creation control, global destinations, a labelled Projects group, indented project tools and a
composer with a small bottom toolbar. Its perspective, cropping and marketing composition preclude
exact size measurements. Its destination labels do not authorize adding unimplemented features.

## Element inventory

| Element                           | Visible primary evidence                                                                                                                                                                                                                                        | Transfer to this product                                                                                                                                                                                                                               |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Expanded and collapsed navigation | [Lightbound 01](https://acedesign.io/work/lightbound/01.webp) depicts both an icon rail and a wider text rail; project and chat groups have quieter headings.                                                                                                   | A compact organization rail with explicit matter tools, consistent icons and a clear selected row. Collapsed navigation retains accessible labels and tooltips.                                                                                        |
| Organization control              | [Langdock 07](https://acedesign.io/work/langdock/07.webp) shows a name, small mark, chevron and separate collapse button. [Langdock 08](https://acedesign.io/work/langdock/08.webp) depicts its open menu.                                                      | Treat identity as one compact trigger. Keep account actions in a small menu. Do not imply multiple organizations can be switched unless that operation exists.                                                                                         |
| Sidebar hierarchy                 | [Lightbound 05](https://acedesign.io/work/lightbound/05.webp) groups destinations, projects and recent chats. [Langdock 07](https://acedesign.io/work/langdock/07.webp) separates primary navigation from labelled sections.                                    | Use 2–3 meaningful groups and compact rows instead of repeated large section blocks. Existing matter identity and jurisdiction remain inspectable.                                                                                                     |
| Working frame and header          | [Lightbound 05](https://acedesign.io/work/lightbound/05.webp) gives a table the whole white canvas beneath a thin breadcrumb seam. [Teamloom 01](https://acedesign.io/work/teamloom/01.png) separates global chrome, secondary navigation and the task surface. | One primary white working area. Context and actions share a compact header. Avoid wrapping every section in another bordered card.                                                                                                                     |
| Initial Assistant surface         | [Lightbound 03](https://acedesign.io/work/lightbound/03.webp) centers a short question prompt and composer; secondary work appears beneath it.                                                                                                                  | Center the useful starting action in a bounded column. Present a short question prompt and ready source scope, with secondary limitations in disclosure. Keep actual processing consent and blocking errors visible.                                   |
| Composer                          | [Langdock 05](https://acedesign.io/work/langdock/05.webp) depicts a single rounded input area, bottom controls and an adjacent context row.                                                                                                                     | One labelled textarea with a small toolbar for sources and the real submission action. Source chips show filenames and removable selections. No fake voice, web, model-selection or integration controls.                                              |
| Source/context picker             | [Langdock 05](https://acedesign.io/work/langdock/05.webp) depicts an anchored tools panel with a small heading and icon rows.                                                                                                                                   | Use an anchored source-scope panel, native labelled checkboxes and selected count. Keep exact version identity accessible in details. A selection control must expose its real scope rather than imply the entire matter was read.                     |
| Menus and secondary information   | [Langdock 06](https://acedesign.io/work/langdock/06.webp) depicts a selected model, a compact menu and a contextual information card; [Teamloom 03](https://acedesign.io/work/teamloom/03.png) depicts a compact filter menu.                                   | Compact surface, icon/label alignment, separators between groups, selected mark and clear disabled state. Use a menu for actions and a popover for forms/checkbox collections. Exact citations need a click/focus inspection route, never hover alone. |
| History                           | [Lightbound 01](https://acedesign.io/work/lightbound/01.webp) and [05](https://acedesign.io/work/lightbound/05.webp) depict truncated chat titles beneath a quiet group label.                                                                                  | One-line question titles, small status indication and progressive details. Preserve immutable independent requests; visual history must not imply conversational memory.                                                                               |
| Work beside the Assistant         | [Lightbound 04](https://acedesign.io/work/lightbound/04.webp) places a narrow Assistant beside a wide table, with a composer at its foot.                                                                                                                       | Keep answer/source inspection within the same working area and preserve the lawyer's place. Responsive panes become explicit views, not squeezed columns.                                                                                              |
| Modal structure                   | [Twin 03](https://acedesign.io/work/twin/03.webp) depicts one centered white dialog, top-right close control, short introduction, task content and two footer actions. [Langdock 04](https://acedesign.io/work/langdock/04.webp) depicts a wider staged drawer. | Use the centered compact pattern for create/confirm tasks. Reserve wider dialogs for real multi-column tasks. Keep title, fields, errors and footer clear; guard dismissal while a command has an uncertain outcome.                                   |
| Keyboard-oriented choice          | [Twin 07](https://acedesign.io/work/twin/07.webp) depicts one highlighted choice and visible keyboard hints.                                                                                                                                                    | Use real arrow-key menu navigation and Enter/Space activation through maintained primitives. Display shortcut hints only for implemented shortcuts, with no typing-field interception.                                                                 |
| Hover/contextual help             | [Twin 04](https://acedesign.io/work/twin/04.webp) depicts a small contextual card beside a navigation item. [Langdock 09](https://acedesign.io/work/langdock/09.webp) depicts contextual onboarding help.                                                       | Tooltips explain icon-only controls; meaningful source information remains available by click and keyboard. Do not obscure the work with persistent teaching cards or make essential permission information hover-only.                                |
| Status and chips                  | [Teamloom 02](https://acedesign.io/work/teamloom/02.png) uses compact count/status labels; [Lightbound 05](https://acedesign.io/work/lightbound/05.webp) uses small state chips in a table.                                                                     | Small neutral counts, restrained semantic color and text labels. Keep cancelled, unknown, unavailable and failed states distinct; a color dot alone is insufficient.                                                                                   |
| Empty states                      | [Teamloom 01](https://acedesign.io/work/teamloom/01.png) presents one short title, one line and one action.                                                                                                                                                     | Say what is missing and provide the actual next action. Do not replace empty states with technical architecture prose or imply unsupported integrations.                                                                                               |

## Proposed local dimensions and visual rules

These are implementation targets to validate against our rendered screens. Existing
[DESIGN.md](../../DESIGN.md) remains the token authority until the implementation deliberately
updates it.

| Primitive                | Local target                                                                                                                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expanded rail            | Approximately 224–240px; 12px horizontal inset; no large boxed identity block.                                                                                                                                             |
| Collapsed rail           | Approximately 44–52px with visible focus, accessible names and collision-aware tooltips.                                                                                                                                   |
| Navigation and menu rows | 32px desktop rows, 16px icons, 8px icon/label gap; increase touch targets on small screens.                                                                                                                                |
| Navigation groups        | 20–24px separation; muted 11–12px labels; count at the far edge rather than another line.                                                                                                                                  |
| Work header              | Approximately 44–48px; 16–24px horizontal inset; title, context and small actions share one seam.                                                                                                                          |
| Reading/Assistant column | Approximately 680–760px maximum, with real room for a source inspector when opened.                                                                                                                                        |
| Composer                 | Approximately 12px radius, 12–16px inset, one border, no nested textarea frame; toolbar below prose.                                                                                                                       |
| Context chips            | Approximately 24–28px high; 12px label, 14–16px icon, explicit remove button where selection is mutable.                                                                                                                   |
| Popover/menu             | Approximately 220–280px ordinary width, 4–6px inner inset, 8–10px radius; one subtle border and shadow. Forms may require more width.                                                                                      |
| Small dialogs            | Approximately 440–520px maximum width, 20–24px inset, 16–20px section gaps; footer actions consistently aligned.                                                                                                           |
| Typography               | Retain local Public Sans for controls and Source Serif 4 for canonical source reading; 13px controls, 14px prose, 11–12px metadata, 18–20px dialog headings. No claim that these are Ace's exact fonts.                    |
| Color and seams          | Existing warm near-neutral ground, white work surface, quiet 1px borders, restrained selection fill; black primary action and semantic color only where meaningful.                                                        |
| Motion                   | No navigation delay; small optional pointer-open overlays around 125–180ms opacity/transform. Reduced motion and keyboard opening remain immediate. These timings are our recommendation, not observed portfolio behavior. |

The important resemblance is the hierarchy and spacing system across every view, not a decorative
chat card added to unchanged surrounding chrome. Apply shared button, field, menu and dialog rules
to existing matter creation, upload, task, review, Library, source and note flows incrementally.

## shadcn and dependency recommendation

Official [component documentation](https://ui.shadcn.com/docs/components) now offers Base UI, React
Aria and Radix variants. The inspected
[manual installation](https://ui.shadcn.com/docs/installation/manual) explicitly uses Tailwind. The
actual [dialog registry item](https://ui.shadcn.com/r/styles/new-york-v4/dialog.json) and
[dropdown registry item](https://ui.shadcn.com/r/styles/new-york-v4/dropdown-menu.json) include
Radix composition, utility classes and icon imports. They are not drop-in components for our current
plain-CSS Vite application.

Use owned `components/ui` wrappers with the shadcn composition/slot conventions, backed by one
maintained unstyled primitive family and styled through our existing tokens. Retain native buttons,
inputs, textareas, checkboxes and functioning native dialogs where appropriate. The first useful
additions are DropdownMenu, Tooltip and Popover; a menu must not contain arbitrary form controls
under menuitem semantics. Keep product state and authorized mutations outside the primitive layer.
No Tailwind migration, global reset, new icon family, animation package or whole-app component
rewrite is needed to achieve the requested appearance.

The [Radix introduction](https://www.radix-ui.com/primitives/docs/overview/introduction) documents
unstyled incremental adoption and recommends its tree-shakeable aggregate package. Read-only npm
registry metadata on the checked date reported the following exact versions and React 19-compatible
peer ranges:

| Package                         | Verified version | Licence | Proposed use                                                                       |
| ------------------------------- | ---------------- | ------- | ---------------------------------------------------------------------------------- |
| `radix-ui`                      | `1.8.1`          | MIT     | Preferred single-family import if several primitives ship together.                |
| `@radix-ui/react-dropdown-menu` | `2.2.1`          | MIT     | Alternative targeted action-menu dependency.                                       |
| `@radix-ui/react-tooltip`       | `1.4.1`          | MIT     | Alternative targeted tooltip dependency.                                           |
| `@radix-ui/react-popover`       | `1.3.1`          | MIT     | Alternative targeted source-scope panel dependency.                                |
| `@radix-ui/react-dialog`        | `1.3.1`          | MIT     | Only if a concrete dialog needs capabilities beyond the existing native component. |
| `@radix-ui/react-slot`          | `1.5.0`          | MIT     | Only if the wrapper actually requires composed triggers.                           |
| `@base-ui/react`                | `1.9.0`          | MIT     | Compatible alternative studied; do not add a second primitive stack.               |

Choose the aggregate package or targeted packages consistently. Pin installed direct versions,
inspect their actual transitive lockfile diff and lifecycle scripts, and update web notices. The
[shadcn MIT licence](https://raw.githubusercontent.com/shadcn-ui/ui/main/LICENSE.md) requires its
copyright and licence notice when substantial source is adapted. The
[Radix MIT licence](https://raw.githubusercontent.com/radix-ui/primitives/main/LICENSE) carries the
WorkOS notice. This research does not install packages or certify a not-yet-reviewed lockfile.

For reproducible source adaptation, the inspected Popover and DropdownMenu source files both last
changed at upstream commit `c257f688cf4de7ec10cc1be84cad29cd4631182c`. The exact
[Popover source](https://github.com/shadcn-ui/ui/blob/c257f688cf4de7ec10cc1be84cad29cd4631182c/apps/v4/registry/new-york-v4/ui/popover.tsx),
[DropdownMenu source](https://github.com/shadcn-ui/ui/blob/c257f688cf4de7ec10cc1be84cad29cd4631182c/apps/v4/registry/new-york-v4/ui/dropdown-menu.tsx)
and
[full licence notice](https://github.com/shadcn-ui/ui/blob/c257f688cf4de7ec10cc1be84cad29cd4631182c/LICENSE.md)
were retained privately with file hashes under `.artifacts/ace-workspace-system/upstream/`.

Our shared content wrappers should render inline by default, without a body-level Portal. Hidden
React Activity workspaces must not leave private source content visible or focusable outside their
owner. Keep eviction and source-revocation behavior authoritative, verify inherited hidden state,
and test inline overlay collision/clipping at desktop and narrow widths. Preserve the existing
native dialog's top-layer, revalidation and dirty-draft semantics while updating its visual rules.
The upstream shadcn wrappers' default Portal is an intentional adaptation point, not a requirement
to copy unchanged. [Radix Popover](https://www.radix-ui.com/primitives/docs/components/popover)
documents Portal as a separate composition part.

Native focus management, inline source controls, stacked dialogs, outside click, Escape/Tab/arrow
navigation and reduced motion must be verified under our actual CSP. Library defaults do not
substitute for those application-level tests. Guard dirty drafts and uncertain commands when
dismissing overlays; a visually cleaner workspace must retain current authority, processing
disclosure and exact-source inspection.

## Acceptance for the implementation

Review actual desktop/tablet/phone screenshots of the shell, source panel, Assistant composer,
answer/citation inspection and at least one real dialog and open menu. Check selected/hover/focus,
disabled, long-name, empty, error, pending and unknown states. Verify no overflow at 390px and that
overlay content remains operable without hover. Test keyboard entry and return focus, click outside,
source selection persistence, stale-result suppression and source revocation. Keep all existing test
fixtures synthetic and run browser checks through their disposable database controller.

The outcome should be a visibly consistent shared workspace system. This document itself does not
claim those screens, dependencies or behaviors have been implemented.
