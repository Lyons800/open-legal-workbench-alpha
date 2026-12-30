# Workspace design research

Checked 2 November 2026. This research informs the browser workspace's next visual foundation. It is
not an accessibility certification, competitor acceptance test or legal-quality evaluation.

## Decision for this slice

Keep React/Vite, plain CSS, local Public Sans and Source Serif 4, and the existing authorized
workflows. Build app-owned native Button, PageHeader and SearchField components first. Establish
consistent navigation, headers, lists, form controls, source inspection and responsive behavior
across the shipped workflows. Do not add a headless library merely to obtain a visual style.

When a real overlay, combobox or complex collection requires one, evaluate one primitive family in a
bounded implementation spike under the built application's current CSP. Headless adoption is a
separate dependency decision. No new dependency or runtime service was installed for this research.

## Evidence and access limits

The source inspection found React 19.3.1, Vite, native form controls and plain CSS, with no existing
headless component framework. The built HTTP application currently sends `style-src 'self'` and
`script-src 'self'`. Preserve that boundary during this visual pass. The separate sandboxed original
preview has its own policy; it is not permission to weaken the application policy.

The authenticated Linear and Legora products were not available. Observations below come from
first-party documentation and published images, which were visually inspected. Legora product images
are marketing composites. They support layout observations, not claims about current live behavior,
accuracy, accessibility, scale, licensing or performance. Some direct documentation paths were
unavailable; no access-controlled product was bypassed.

## Reference patterns

Linear's [12 March 2026 refresh](https://linear.app/now/behind-the-latest-design-refresh) describes
quieter inactive navigation, smaller icons, fewer separators and predictable header actions. Its
published header diagram separates location, view controls and content. Its sidebar comparison shows
muted inactive items with additional vertical space. These are useful hierarchy decisions; copying
its dark palette or desktop window chrome is unnecessary for this browser product.

Linear's [project documentation](https://linear.app/docs/projects) groups resources and views around
an owned project and offers a toggled details sidebar.
[Custom views](https://linear.app/docs/custom-views) represent filtered perspectives on existing
work. A shared link does not grant access. Our matter navigation and exact version links should
preserve the same distinction between location and authority, without implying that saved views or
favorites already exist here.

Legora's [Tabular Review page](https://legora.com/product/tabular-review) describes document rows,
question columns and expanded cells with reasoning and source documents. Its published hero image
shows a selected row and a focused citation popover containing filename/page, a highlighted
quotation and a route into the full document. This suggests a useful reading order: brief result,
inspectable source passage, then the full source. Reusable templates and review/lock controls are
vendor claims, not independently tested behavior. Our existing criteria, exact source reader and
human review boundaries own their actual meanings.

Legora's [aOS page](https://legora.com/product/aos) organizes its product story around interfaces,
legal capabilities, context/knowledge, integrations, orchestration and governance. That is a product
architecture description, not evidence that all of those names belong in our sidebar today. Its
[Editor page](https://legora.com/product/editor) connects analysis with work products and explicit
accept/reject controls. Artifact approval, Word acceptance and unsupported integrations remain
separate gates in this repository.

The proposed original workspace therefore uses a quiet labeled rail, a compact location/header,
local view controls, a fluid work surface and a focused inspector when an object is selected. Lists
and real legal objects carry the page, rather than decorative metrics or peer cards. Source text
keeps its distinct reading typography. Color primarily conveys selection, failure, uncertainty or
review state; state words remain visible without relying on color.

## Primitive candidates

| Candidate        | First-party evidence                                                                                                                                                                                                        | Practical tradeoff                                                                                                                                                      |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base UI          | [Unstyled and composable](https://base-ui.com/react/overview/about), with React 17+ and Vite support. Its [quick start](https://base-ui.com/react/overview/quick-start) documents a tree-shakable package and portal setup. | First candidate for a later Dialog/Menu/Combobox spike. Keep CSS and tokens app-owned; measure actual bundle and integration behavior.                                  |
| Radix Primitives | [Incremental adoption](https://www.radix-ui.com/primitives/docs/overview/introduction), unstyled parts and documented [focus/keyboard behavior](https://www.radix-ui.com/primitives/docs/overview/accessibility).           | Credible alternative. Choose one family for overlapping controls; coordinate versions if installing individual packages.                                                |
| React Aria       | [Style-free accessible components](https://react-aria.adobe.com/) and a [Table](https://react-aria.adobe.com/Table) with directional navigation, selection and sorting.                                                     | Evaluate if richer collections or internationalized controls become a real requirement. Its collection model would change more incumbent code than a visual refinement. |

Base UI and Radix publish MIT licenses:
[Base UI](https://raw.githubusercontent.com/mui/base-ui/master/LICENSE),
[Radix](https://raw.githubusercontent.com/radix-ui/primitives/main/LICENSE). React Aria's repository
publishes [Apache 2.0](https://raw.githubusercontent.com/adobe/react-spectrum/main/LICENSE). These
are permissive source licenses; inspect exact selected package versions, transitive notices and the
complete distributed artifact before adoption. No candidate was benchmarked here, so no smallest,
fastest or universally most-accessible claim is supported.

Base UI's [CSP Provider documentation](https://base-ui.com/react/utils/csp-provider) explicitly
identifies inline style/script behavior and offers nonces or disabled inline style elements. A
future spike must prove the selected controls under the existing built CSP, including focus return,
scroll locking, stacking and mobile behavior. It must not introduce an unconditional `unsafe-inline`
exception or CSS-in-JS requirement. Keep native HTML controls when they already solve the task.

The W3C [modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) requires
contained focus, an accessible name, dismissal and appropriate focus restoration. An
[interactive grid](https://www.w3.org/WAI/ARIA/apg/patterns/grid/) requires real directional focus
management. Styling a native table does not justify adding a grid role without its behavior.

## Design and agent process

The installed Emil design-engineering skill supplies interaction craft, with the app-screen taste
and Impeccable guidance supplying hierarchy and evaluation. Emil's own
[animation article](https://emilkowal.ski/ui/good-vs-great-animations) explains origin-aware
overlays, contextual easing and cases where functional interfaces should change immediately. Prefer
immediate repeated keyboard navigation, visible focus and reduced-motion support. Add motion for an
explained state transition; avoid a new animation dependency for hover or selection.

Anthropic's
[24 March 2026 harness research](https://www.anthropic.com/research/harness-design-long-running-apps)
reports benefits from separating a generator from a skeptical evaluator with concrete criteria. That
is a useful process experiment, not proof of a universally best agent architecture. Its
[frontend design skill](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)
and Vercel's [official agent skills](https://github.com/vercel-labs/agent-skills) are additional
references; no external skill was installed. Base UI provides Markdown docs, and
[React Aria documents its agent resources](https://react-aria.adobe.com/ai). Prefer exact current
component documentation over accumulating overlapping skills.

Apply one coherent direction with explicit file ownership for parallel work. Implementers preserve
routes, semantic labels, forms, authorization generations, pending-operation guards and exact source
bindings. An independent reviewer inspects the actual diff and rendered result rather than relying
on the implementer's description.

Verify representative populated, empty, loading, error, unavailable-processing, pending/unknown,
revoked-access and long-content states. Compare actual built screenshots at desktop, tablet and
phone sizes; include keyboard traversal, focus restoration, zoom, reduced motion and overflow
checks. Use semantic browser locators and the existing isolated regression controller. A screenshot
alone does not establish a working workflow, and a passing data test does not establish visual
quality.

Keep changes reviewable: native primitives and shared tokens first, then complete surface
refinements and relevant regression evidence. Update implementation claims only after the
corresponding checks pass. Real Word, firm identity/TLS, private-source custody and qualified
UK/Ireland usefulness remain outside the claims established by this design pass.
