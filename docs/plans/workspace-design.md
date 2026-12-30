# Workspace design foundation

The user requested a substantial pass across every shipped workflow, with the clarity of Linear and
Legora and Emil Kowalski's interaction craft. This is a browser application for sustained legal
work, with exact sources, drafts and review decisions carried through the interface.

## Direction and ownership

Use a quiet labeled firm rail, compact matter identity, one visible set of matter destinations,
local view controls and a fluid working surface. Keep readable source typography distinct from
interface typography. Lists and evidence carry the screen; controls and navigation recede. Preserve
native links, keyboard focus, explicit human saves and the existing narrow-screen list/detail flows.

The [research](../research/workspace-design-2026-11-02.md) records first-party references, image
access limits, primitive comparisons and agent-process findings. It supports design decisions, not
claims about competitor performance or the legal quality of this platform.

One direction owner coordinates independently assigned shell/matters, tasks/Library and
documents/reviews work. A separate evaluator reviews actual diffs and rendered evidence. Shared
primitives stay in `apps/web/src/ui`; no separate package is justified by one runtime consumer.

## This delivery

- Semantic spacing, type, surface, selection, focus and control tokens; local fonts and existing
  CSP.
- Native Button, PageHeader and SearchField primitives used by actual workflows.
- Firm navigation, matter headers, directory and overview with less duplicated chrome.
- My work and matter tasks, including focused tablet inspectors and phone authoring.
- Both Library collections, exact-version inspection and publication/adoption surfaces.
- Source reading, extraction fidelity, review cases and review tables using the same visual system.
- Pointer feedback, immediate keyboard interaction and reduced-motion support.

This does not add a global search service, native document editor, integration or new model
capability. Those destinations should appear when their real workflows are implemented.

## Verification and handoff

Run the full quality gate and the existing isolated built-CSP, Vite and forwarded-browser
regressions. Use synthetic, persisted workflows for populated, empty, long-content, pending,
unknown-outcome and revoked-access cases. Retained-draft and recovery assertions remain behavioral
tests; screenshots supplement them.

Review desktop, tablet and phone captures, with specific checks at the new focused-inspector
boundary. Keep before/after source identity, capture validity and measured layout facts with the
private evidence. Existing capture hooks supply populated baselines; missing historical empty-state
captures must remain explicitly missing. Run one final design detector and independent rendered
review, then document the shipped tokens and limitations.

Commit the sourced decisions and complete UI change separately from the preceding selected-cell
assistance feature. Open a stacked draft PR and inspect its CI. Keep findings and artifact evidence
bound to the source they actually verified.

## Following work

Use the same primitives when deeper workflow changes are justified by observed use: faster source
comparison, richer review-table navigation and lower-friction criteria adoption. Evaluate Base UI
for a real complex overlay or picker through a built-CSP/focus/keyboard spike. Do not install an
overlapping component stack to obtain a visual style. Pilot testing and actual Word acceptance
remain separate product gates.
