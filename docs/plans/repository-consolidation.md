# Repository consolidation: 2 November 2026

This checkpoint combines the 45 open PR heads captured below into one reviewed merge candidate for
`main`. It preserves original commit IDs and keeps existing feature branches and linked worktrees.
Acceptance belongs to the consolidation PR's actual head and subsequent `main` checks; this record
is the source/ancestry decision, not a substitute for those results.

## Source and history decisions

The product spine ends at PR #45, `705fc5ccc46aea9347d3f732ee3cd6ee1276ab84`. Its ancestors contain
the complete source/review, evaluation, workspace, document-engine experiment, native and container
installation, Tasks, Library and review-table implementations.

PR #43 adds independent bounded DOCX diagnostics from the Library-discovery baseline. Merge its
source normally and retain both entries in the decision/research indexes. Its confinement and
preservation rules remain authoritative; diagnostic observations do not approve document output.

The historical self-host stack (#18, #20, #22, #26 and #24) ends at
`7278c7f7533aa47b3f46663dcbd317ea1cfcede0`. [ADR 0047](../decisions/0047-native-release-recovery.md)
records its deliberate adaptation from schema 8 into the newer product at `16eb596`. Of its 49
changed paths, 37 exist in the current product: ten byte-identical and 27 evolved. Every historical
executable/test/helper path is present. The twelve absent paths are historical documentation, with
the original decisions already linked at immutable commits from ADR 0047.

Reconcile that historical head using a history-only merge parent. Its before/after Git tree must
match exactly. The current preflight, all-consumer parser isolation, private secret composition,
application-role/schema checks and bounded readiness remain the adapted implementations. Restoring
old schema-8 source or active installation guides would undo that adaptation. Original historical
commits and documentation remain reachable, without duplicating runtime implementations.

Merge dependency PRs #2 and #3 with their original commits, then use their verified exact upstream
checkout v7.0.1 and setup-node v7.1.0 pins consistently across all workflows. Preserve each step's
existing options, explicit source ref, permissions, limits and isolated execution boundaries.

Use regular merge commits throughout. Squash/rebase would replace original identities, including
`703bceaf12c10305cd859faedbad2134df88f376`, which the original schema-13 package proof pins.

## Original head manifest

Each saved head must be an ancestor of the final candidate and then `origin/main`. Retarget the
original PRs to `main` before the consolidation merge, preserving their heads. GitHub documents
[respecting original ancestry through indirect merges](https://docs.github.com/en/pull-requests/reference/pull-request-merges#indirect-merges).
Afterwards, verify all 45 original PRs report `MERGED`; closing them is not equivalent. Do not
delete branches or rewrite linked worktrees as part of consolidation.

| PR  | Original head                              | Original base                               |
| --- | ------------------------------------------ | ------------------------------------------- |
| #1  | `ca8aaa6ac88b8315dfb5fef70a425287e36cab48` | `main`                                      |
| #2  | `63f9ae45a798d01c90445a42287a52463b53b131` | `main`                                      |
| #3  | `4b3560d56e353818d06a2d5e8aa12bde76c20097` | `main`                                      |
| #4  | `23979161b193a988c06e6cfa6cfff9b86a79480e` | `feat/evidence-backed-reviews`              |
| #5  | `a6a60f740c68514f3a34c91aabed2e2ed661f18b` | `test/browser-regressions`                  |
| #6  | `fa3a2c4f2b77e8bab4d97fdfc7fa4783590ab8ff` | `docs/assisted-review-milestone`            |
| #7  | `b7f5d5aa85ca6ed009fa2813c2ff1f8e44d7cb96` | `feat/processor-permissions`                |
| #8  | `e3dce262fbc173cc0e42ec81f772c98728605b9d` | `feat/durable-review-execution`             |
| #9  | `63b965076a791076851ee724fcefa56856ad02c9` | `feat/validated-assessments`                |
| #10 | `94dac6b264847e97e89fe5ae253ca5146fd2b637` | `feat/browser-assessment-review`            |
| #11 | `897be38207bf375701c9004b3ca9dec23323af47` | `feat/assessment-acceptance`                |
| #12 | `cb7e7922eb7147fdf22edacdbb999de42d7408b1` | `feat/qualified-review-scorecards`          |
| #13 | `1547b2a905436a589932638d56962b07dfc37d1b` | `feat/private-evaluation-cases`             |
| #14 | `6a554bc4813dc84348dcfff16948a3d8d807ad25` | `feat/private-docx-ingestion`               |
| #15 | `521142892c1749a6a2b97368c1a55071d4d3f2a6` | `feat/human-extraction-fidelity`            |
| #16 | `0e4450278d73f8690858f0414275b7cc3152e2ba` | `feat/web-extraction-fidelity`              |
| #17 | `07a5307f72e91e6730f833297d40411cae8c6da3` | `feat/web-fidelity-admission`               |
| #18 | `8668869986fd98a926fd3255c8e2b1f738cacb33` | `feat/legal-os-plan`                        |
| #19 | `1cf882ec77ac46193d3a09b429dc1e4659573bb0` | `feat/legal-os-plan`                        |
| #20 | `4d6aa6c843d07d972c062afc110371beee52ed1c` | `feat/self-host-preflight`                  |
| #21 | `544a65833caed2c566cf8b45a865b47a5763f526` | `feat/platform-workspace`                   |
| #22 | `b2a84d8fa88c1b6f9b62441066f438a76901d63c` | `feat/parser-isolation`                     |
| #23 | `2f56eec1edd707cd94b3cf42ab004207c612d24a` | `feat/source-bound-proposals`               |
| #24 | `7278c7f7533aa47b3f46663dcbd317ea1cfcede0` | `feat/parser-descriptor-closure`            |
| #25 | `729d02b6f00ebdd4501eca87d9defb3de6933a8b` | `feat/docx-structural-proof`                |
| #26 | `0d36d0410d11fad87254a22a06c97254c0473b1b` | `feat/self-host-installation-prerequisites` |
| #27 | `f82342e52be33e2e6392474b7d63c179697c50e9` | `feat/docx-live-session-bindings`           |
| #28 | `5a3821a5fa2cf5305e28a0036e93e73157b564ba` | `feat/docx-saved-candidate-proof`           |
| #29 | `741df1a736e759a122ff43d3fd872a7bfc8a0b0d` | `feat/docx-tracked-batch-proof`             |
| #30 | `0d053da43e549e2d459008a92581bfdbf7f798e3` | `feat/proposal-docx-target-inspection`      |
| #31 | `c73146a93be427a57fecdce4465d8d95e2e5380c` | `feat/confined-docx-runtime-proof`          |
| #32 | `605b5bc05bd23c9ff63416481b62d24a18a9a7d3` | `feat/confined-docx-candidate-proof`        |
| #33 | `c032b40d8e8967a96f283d08fc17d87bc3961ac9` | `feat/durable-candidate-preparation`        |
| #34 | `fcc1fca3721b37e1b6fa873b72e8176be36ec96b` | `feat/browser-candidate-preparation`        |
| #35 | `820f1cdd44b3d623911d1342b445b89a7b33dd1d` | `feat/candidate-comparison-review`          |
| #36 | `4ded49068225cd2ead0d440fc75a9acb59ba5608` | `feat/docx-word-acceptance`                 |
| #37 | `8050fdd8f3c47f52104a48d39cd8f7d6f322b136` | `feat/legal-work-tasks`                     |
| #38 | `4eecfff30e584630e4a9503655a58ee437c90176` | `feat/manual-review-tables`                 |
| #39 | `2b47cdd06412c4309084a9ea9468db33af005862` | `feat/self-host-release-assembly`           |
| #40 | `30b6a25c7c42c220d0c01b86155dd04c44e17e88` | `feat/container-clean-host`                 |
| #41 | `2523c188c229fdf246552ff1bad5e3b5a289f830` | `feat/compose-admin-lifecycle`              |
| #42 | `703bceaf12c10305cd859faedbad2134df88f376` | `feat/independent-admin-acceptance`         |
| #43 | `ed0cabfc1924705f5fdad1d58ef2a22fde635680` | `feat/criteria-library-discovery`           |
| #44 | `82dee286cca360376aa49c8e814858335b69a91e` | `feat/criteria-library-discovery`           |
| #45 | `705fc5ccc46aea9347d3f732ee3cd6ee1276ab84` | `feat/governed-criteria-library`            |

## Acceptance and continuation

Run complete quality, isolated integration and the default isolated browser command on the combined
source. The CI candidate must pass Workbench, all five browser cohorts, actual native and container
assembly/upgrade/encrypted restore, and both DOCX proof jobs. Original stale CI failures are not
relabelled as passes; combined-head evidence verifies the actual reconciled source and action pins.

Before the manual consolidation merge, compare current `main` with the tested base, verify all saved
heads are ancestors, require clean committed source and bind the merge to the tested head.
Afterwards, verify PR states, ancestry and `main` CI. No deployment, provider transmission or
production access is part of this merge.

The next proposed product milestone is [evidence-backed table-cell assistance](table-assistance.md).
Native Word acceptance and independent firm operation retain their own gates; neither is needed to
develop the next bounded local feature.
