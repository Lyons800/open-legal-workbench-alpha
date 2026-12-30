# Consolidated alpha review candidate — 5 November 2026

Status: **release review and validation in progress**. This checkpoint assembles the existing
product stack for one review against `main`. The final release PR and its exact-head checks own the
handoff; the checkpoint does not establish deployment, live-model quality or firm acceptance.

## Source identity and scope

| Identity                       | Exact source                               | Schema |
| ------------------------------ | ------------------------------------------ | ------ |
| Review base, current `main`    | `6b9b4d78416e4b48b0e38be8a2d3d2360d4b6437` | 15     |
| Inherited product head, PR #67 | `f73a5e7b12e439438cfc3e91777615172b048b68` | 23     |
| Joined retrieval/UI foundation | `e4b1529215e2b288454a0a7e1fbcc0f2403bff25` | 21     |

The inherited product delta is 43 commits and 420 files (+63,788 / −1,628 lines). The release branch
preserves that ancestry. Subsequent review fixes and this guide are additional changes whose final
commit identity must accompany validation. Prior topic-head passes do not substitute for checks of
the combined candidate.

The candidate includes explicit table-cell saves and selected-cell batches, the shared workspace
design, independent cited matter questions and editable notes, content search and saved evidence,
human evidence-backed notes, bounded retrieved questions, private multi-turn conversations and
explicit publication of a conversation answer as a note.

## Included dependency stack

Every head below is an ancestor of the inherited product head. Dependencies name the original review
base; the consolidated release PR targets the single `main` base above.

| PR  | Scope                                     | Exact included head                        | Dependency                |
| --- | ----------------------------------------- | ------------------------------------------ | ------------------------- |
| #50 | Cell inspection and explicit human saves  | `147abe28b328460f18d6143c8f03bd98cbdcd8f6` | `main`                    |
| #51 | Selected-cell assistance batches          | `4b2c48b88af23f896c51e4714d8f37fef52f899c` | #50                       |
| #52 | Shared workspace controls and layout      | `c05e0a6b76c1ad70a9781641e60961b26ec718c2` | #51                       |
| #53 | Matter Assistant and versioned notes      | `6d44627a365e03e3d6db4d7f5cd79a349b3d112c` | #52                       |
| #54 | Ace-informed workspace presentation       | `318f2b8d4e1efc2c9183505c085ec6b1feb7942c` | #53                       |
| #55 | Matter-knowledge plan                     | `fa6e85a9e66549c19fb05b8d44a40e339fec8b05` | #54                       |
| #57 | Content search and exact evidence capture | `eedc9bc909ad6b153871a1e05710a1097ebf43e5` | #55                       |
| #58 | Human evidence-backed notes               | `407b172a0e5255c3a69d43d70d7966bcc2c98e53` | #57                       |
| #59 | Connected matter-intelligence plan        | `c0b736efc79f0784b9ddd032f015669add62638e` | #58                       |
| #61 | Publisher authority lock ordering         | `317d4cd116a627d9cc2e5e025674271125275112` | #59                       |
| #60 | Offline passage-retrieval baseline        | `4439f26e15a4a3d835ae330d0c8489d132d0e964` | #61                       |
| #62 | Quieter document/Assistant workspaces     | `ce54c305a63846676921488411fc8a43e19699fe` | #61                       |
| #63 | Workspace navigation and interactions     | `17b0fe4308b44ca55deab206fa8a4cc7ecd39e95` | #62                       |
| #64 | Frozen retrieval and durable assistance   | `8f3d8c2fed63c15812a6a9bf2d91628001ce80cd` | #60                       |
| #65 | Retrieval previews and cited Assistant UI | `cc1894ab6cac21705265661a4200ed8819091ae4` | Joined #63/#64 foundation |
| #66 | Private source-bound conversations        | `5b2abf71beda6c45a2312001ca83cd874ad4065e` | #65                       |
| #67 | Conversation answers as editable notes    | `f73a5e7b12e439438cfc3e91777615172b048b68` | #66                       |

The branch `integration/retrieval-workspace` joins the independently reviewed UI (#62–63) and
retrieval (#60/#64) lanes at the exact foundation above, including their follow-up fixes. It is
already in #65–67's ancestry. Existing topic PRs retain their review history; the release does not
require replaying their commits or rewriting their heads.

## Excluded work

| PR  | Exact excluded head                        | Reason                                                                            |
| --- | ------------------------------------------ | --------------------------------------------------------------------------------- |
| #56 | `e92b35be6b4e87f661ad790fd468469295df16c1` | Independent PDF extraction research; product PDF intake remains unimplemented.    |
| #47 | `3b6a1308a5b75821e3ebd6d3f3c28b48ebb311f3` | Separate typescript-eslint dependency update.                                     |
| #48 | `d951187f82689dcbcb0c53e4a04fcc16b377b71a` | Separate Node 26 type update; the candidate retains its pinned Node 24 toolchain. |

## Review lanes and material risks

| Lane                                     | Principal code/contracts                                                | Review focus                                                                                                                        |
| ---------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Table assistance, schemas 16–17          | Table-assistance module, PostgreSQL saves/batches, browser tables       | Frozen cells, explicit human saves, concurrent revisions, shared budgets and uncertain outcomes.                                    |
| Assistant and notes, schema 18           | Matter-assistant application/repository, model adapter, named contracts | Exact source versions, literal citations, complete contributing-source restrictions, fencing and immutable origin.                  |
| Search and human evidence, schemas 19–20 | Source-search owner, evidence-note owner, browser source reader         | Canonical UTF-8 spans, authorization before disclosure, projection readiness and evidence/prose separation.                         |
| Retrieval, schema 21                     | Retrieval planner/repository, saved-plan contracts and Assistant UI     | Frozen scope versus supplied passages, coverage/limits, uncited-source revocation and nondispatchable incomplete plans.             |
| Conversations, schema 22                 | Conversation owner and browser workspace                                | Revision/head binding, private history, retained source union, stale plans and cancellation/unknown dispatch.                       |
| Conversation notes, schema 23            | Conversation-note owner, note journals and v3 routes                    | Explicit publication, source-authorized colleagues, immutable selected answer, uncited restrictions and legacy v1/v2 compatibility. |
| Shared browser experience                | App/navigation, shared controls and browser tests                       | Identity changes, late responses, focus/draft recovery, built CSP, Vite and forwarded localhost.                                    |
| Packaging and recovery                   | Migration manifest, application role, native/Compose tools and CI       | Historical migration identity, complete runtime replacement, retained data/privileges, custody and exact upgrade evidence.          |

Inspect the actual `main...candidate` diff in each lane. Independent reviewers should report
specific file/line findings and their disposition, including release fixes, before handoff.
Generated schemas remain derived from `packages/contracts/src`; synthetic acceptance controls stay
outside shipped transports/configuration.

## Review fixes

Independent review found two compatibility regressions in the inherited v3 note owner. The release
fix at `8af65f086eb25e549095b0d749ea2ac49733bfbd` preserves legacy v1/v2 notes bound to any exact
stored extraction, including notes bound to different extractions of one original. Metadata
authorization still locks unique documents in sorted order, checks current complete source
restrictions and validates the exact original/extraction digests. Strict initial-extraction
retrieval admission and dispatch are unchanged.

The same fix normalizes accepted UUID aliases before v3 note comparisons and receipt handling. New
regressions cover original/later-extraction manual and evidence notes, Unicode evidence, source
revocation/restoration, uppercase route identifiers and case-independent command replay. With the
new tests and inherited production files, the focused suite failed on both defects; with the fix,
all 10 focused tests passed in a separate fresh PostgreSQL controller. A separate reviewer inspected
the actual fix diff. These focused results do not replace final combined-candidate checks.

## Installation and upgrade boundary

A fresh manual installation targets schema 23 with optional model/candidate execution disabled. Its
clean artifact, parser, identity and backup behavior require the candidate's own verification.
Packaging tests use owned synthetic data and do not establish independent firm operation.

Current `main` has schema 15. The Compose administrator permits exact unchanged-ledger **adjacent
transitions only**, from 13 → 14 through 22 → 23, plus replacement with the same complete ledger. It
refuses a direct 15 → 23 jump. Operating that adjacent path requires every matching, reviewed
intermediate package and retained recovery identity; this candidate does not claim those packages
have been assembled into one accepted upgrade sequence.

Current container CI's historical package is the genuine schema-22 source at
`5b2abf71beda6c45a2312001ca83cd874ad4065e`; its Compose rehearsal covers **22 → 23**. Native
recovery separately retains historical adjacent rollback/restore/forward-transition exercises. These
results do not prove a direct main-to-candidate Compose upgrade.

Follow the [upgrade guide](../../ops/self-host/compose/upgrade.md) and
[native recovery protocol](../../ops/self-host/recovery.md). Stop every API and worker before
migration and replace all binaries together. Mixed versions, rolling upgrades, downgrades and
PostgreSQL-major upgrades are unsupported. Real installation or deployment remains a separate
authorized operation.

## Candidate validation record

Validation is **in progress**. Record the final candidate SHA, toolchain, command exit status,
counts and limitations in the ignored `.artifacts/release-consolidation/validation.json` and
accompanying step logs. The release PR should link its exact-head GitHub runs and summarize that
record. Private logs are not committed artifacts; prior topic passes remain historical evidence.

Required checks use their owned disposable databases and controllers, never the running development
workspace:

```sh
pnpm check
pnpm test:integration
pnpm test:browser
pnpm retrieval:evaluate
mkdir -p .artifacts/release-consolidation
legal_release_bundle="$PWD/.artifacts/native-release"
legal_release_recovery="$PWD/.artifacts/release-consolidation/native-recovery.json"
pnpm release:assemble --output "$legal_release_bundle"
node scripts/self-host-smoke.mjs --bundle "$legal_release_bundle"
node scripts/self-host-recovery.mjs --bundle "$legal_release_bundle" --report "$legal_release_recovery"
```

`pnpm check` includes formatting, lint/type/boundary checks, generated-contract parity, builds and
core tests. Complete browser coverage includes built CSP, Vite, forwarded localhost, assessments and
candidates with retries disabled. Retrieval measurements establish bounded synthetic mechanics, not
answer quality. Native recovery/smoke retain distinct artifact and transition evidence.

The [Checks workflow](../../docs/historical-workflows/checks.yml) and
[container proof workflow](../../docs/historical-workflows/container-proof.yml) add exact-head CI
evidence, including clean-runner packaging and Compose lifecycle acceptance. The draft release PR
must finish these checks before a release-ready claim. Unrun, failed or environment-blocked checks
stay explicit in the handoff.

## Remaining acceptance gates

Live-provider conformance, supported legal answers and qualified UK/Ireland review remain open. The
existing retrieval corpus is small, synthetic and author-known. Product PDF/OCR intake, professional
artifact approval/export, broader DOCX/native Word acceptance, enterprise connectors and independent
firm IdP/TLS/operations acceptance are separate milestones. This candidate does not enable external
inference or authorize confidential firm use.
