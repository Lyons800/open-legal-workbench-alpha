# Source-bound proposal delivery evidence

28 October 2026. Private draft PR #21, implementation `31ac0a89d61bc248c0e4eb7e5c91242f6045ed28`,
stacked on `feat/platform-workspace` at `1cf882ec77ac46193d3a09b429dc1e4659573bb0` (draft #19).
Implementation and this evidence record use separate commits. The drafts remain unmerged.

## Implemented boundary

[ADR 0027](decisions/0027-source-bound-edit-proposals.md) and the [feature guide](edit-proposals.md)
describe the additive proposal API, migration 9 and manual workspace. The user confirmed **Propose
edit** on a finding, plus an **Edit proposals** tab for the whole review. Exact original/extraction
identities, hashes and one saved UTF-8 evidence span remain frozen across replacement versions.
Decisions bind to the current content version; revision starts unreviewed. Acceptance does not apply
a DOCX edit, generate tracked changes or approve an artifact.

Complete source authorization precedes reads, mutations and receipt replay. Shared review CAS,
frozen content-version bases, immutable history, bounded retention and atomic operation receipts /
outbox prevent silent retargeting, rebasing and duplicated history. Browser writes reconcile exact
commands after uncertain outcomes. Late responses cannot replace newer authorized reads; source
revocation and account changes evict restricted content and drafts, including hidden form values.

## Local engineering verification

Pinned Node 24.22.1 and pnpm 10.20.0. Only owned synthetic fixtures and newly created disposable
PostgreSQL clusters are used; no existing development data, client original or real model provider.

| Gate                                | Recorded result                                                                                                                                          |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                        | Exit 0: formatting, TypeScript, ESLint, boundaries, contracts and builds; 162 compiled Node, 83 script, 20 web and 12 Python tests; 76 generated schemas |
| `pnpm test:integration`             | Exit 0: 147 passed, zero skips, including real PostgreSQL/HTTP proposal persistence and authorization                                                    |
| Focused proposal browser suite      | 16 passed across built CSP and Vite, retries/skips zero                                                                                                  |
| Full sequential `pnpm test:browser` | Exit 0: 110 passed (95 manual, 15 assessment), zero retries/skips; built CSP, Vite and forwarded paths                                                   |

Integration cases cover exact repeated targets, Unicode and deletion, immutable database guards,
receipt reconciliation after reconstruction and later writes, concurrent commands, changed-payload
refusal, cross-case/matter/firm isolation, uncited-input revocation, atomic outbox rollback and the
1 MiB retained-history limit. Browser cases use actual persisted upstream responses and controlled
delay/drop gates. They include whitespace preservation, version-specific decisions, external-version
conflicts, unknown outcomes, hidden completion, stale acknowledgements, revoked sources and equally
authorized account switches. Relationship tests reject schema-valid foreign or incomplete histories.

An earlier full browser invocation recorded 94 passes and one built navigation 404 while the root
integrator mistakenly ran a build against the directory being served by that controller. That run is
not accepted evidence. The final full check finishes before the browser invocation begins; no other
build or UI edit runs during its browser cohorts. This correction does not weaken or skip the failed
regression.

The backend author and frontend integrator reviewed each other's boundaries. A fresh separate
reviewer inspected the actual staged 47-file implementation diff, including contracts, migration,
source authorization, CAS, scoped replay, immutable records, outbox atomicity and delayed browser
responses. No blocking engineering findings remained; the reviewer did not claim to execute the full
suites. Review findings led to frozen draft bases, preserved author text and strict receipt
verification before final acceptance.

## Visual scope and independent finish

The [design finish record](../apps/web/.impeccable/edit-proposals-finish.md) records the ordinary
Operate extension of achromatic-ledger, seed 496707782. Root and a fresh generic finish reviewer
opened all seven actual built-CSP captures at desktop/tablet/phone sizes: 1440 context plus draft
and history at 1440, 768 and 390. These are internally scrolled working viewports, not complete-page
coverage; phone history continues below the fold. Synthetic fixture text remains labelled. A Linux
emoji fallback is a rendering limitation, not lost persisted Unicode.

Taste app source lint reported zero failures/warnings. One Impeccable detector run reported an
out-of-palette metadata color and two 16px source-size advisories. The color now uses incumbent
`--muted`; the 16px source typography has incumbent precedent and does not justify changing global
design files. After fresh captures, the reviewer scored the token fix resolved, with no introduced
visual regressions, and returned `ship` for that scored correction within the captured extension.
This is not visual acceptance of uncaptured states or a functional certification. A fresh documenter
compared the final source/captures with the incumbent system and preserved `DESIGN.md` and its
pre-existing stale/incomplete sidecar. No raster asset ships and no stock authenticated inspector
execution is claimed.

## Pending acceptance and parallel work

GitHub Actions is blocked before job execution by the account billing/spending restriction. The user
requested local completion with CI pending. No GitHub runner result is presented as passed; rerun
the current draft head after that restriction is resolved.

Parser isolation is an independent draft PR #20 on #18, implementation `ce8355f` and evidence commit
`4d6aa6c`. Its separately recorded local gates pass 153 integration and 69 browser tests, including
actual isolation proofs. It is not included transitively in this proposal branch, and local Debian
proof does not establish Ubuntu/AppArmor CI acceptance. Integrate the draft stacks deliberately
before installation acceptance.

Structural DOCX editing, candidate validation, approval/download, supported self-host packaging,
restore/upgrade proof, real-account processing controls and qualified UK/Ireland legal usefulness
remain separate gates. No PR was merged, production migration applied, deployment performed or
provider send authorized by these engineering results.
