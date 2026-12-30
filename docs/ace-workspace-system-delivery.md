# Workspace interaction system

The sidebar and Assistant previously placed navigation, metadata, history and source controls in
competition with the current work. The new system uses a 240px rail with Create new, Search,
implemented destinations and six recent matters; exact matter metadata sits in a popover. Search
supports Cmd/Ctrl+K. The native create-matter dialog has explicit initial and return focus.

Assistant starts with one composer. Documents and Processor popovers group the detailed choices;
History opens only when requested, and More actions contains secondary commands. A selected request
has a readable question/answer layout, exact citation inspection and an independent new-question
composer. A blocked processor's short reason remains visible after its picker closes. Dirty drafts,
uncertain writes and current source authorization retain their existing authority.

Owned Radix-backed components adapt pinned MIT shadcn composition without replacing the existing
plain-CSS application. Inline ownership prevents an overlay from escaping its hidden or revalidating
workspace. Nonmodal menus retain the strict built CSP. Dependency and adapted-source notices are
included in the shipped build, with the precisely version-bound supplemental notice documented under
`scripts/licenses/react-remove-scroll-bar-2.3.8/`.

The reference study is in
[Ace workspace system research](research/ace-workspace-system-2026-11-04.md). The implementation's
design and finish records are in DESIGN.md and `apps/web/.impeccable/`. The verified UI topic head
`17b0fe4` in draft PR #63 passed 589 repository checks, all 483 isolated browser tests across 12
reports, assembled-native smoke verification and all 11 final-head CI checks. Separate
retrieved-question integration has its own proof; these counts are not presented as verification of
a later build.

The public references establish visual direction, not live competitor behavior or product parity.
This UI change adds no capability, legal-quality or production-deployment claim beyond its tested
existing workflows.
