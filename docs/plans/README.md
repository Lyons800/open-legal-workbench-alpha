# Active delivery plan

The [frontier legal OS plan](frontier-legal-os.md) is the active full-product direction: independent
self-hosting, Harvey/Legora breadth and better UX down to cursor/selection details. It records three
dependency-ordered milestones, current gaps and separate engineering/legal/operational acceptance.
The [first bounded increment](frontier-legal-os.md#first-assigned-increment) preserves conversation
composer and answer-to-note draft continuity during successful same-owner authorization refresh. It
is one step toward the full goal; broader source-selection and native-device acceptance follow.

The proposed [born-digital PDF daily workflow](pdf-workflow.md) under
[ADR 0070](../decisions/0070-pdf-workflow-contracts.md) covers original-page/text inspection, mixed
search, PDF-enabled assistance and page-cited saved work through restore. It is a complete milestone
plan with gated dependencies; no PDF product capability or runtime adoption is added by the plan.

PR #68 merged at schema-23 main commit `c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f` on 5 November. The
[consolidation record](../releases/2026-11-05-consolidated-alpha.md) retains its historical review
baseline and validation chronology. The
[new primary-source research](../research/frontier-legal-os-2026-11-05.md) compares current
capability gaps without claiming live-model, Word or independent firm acceptance. Compose upgrades
remain adjacent-only; a direct historical 15 → 23 jump remains unsupported.

The earlier [matter-intelligence proposal](matter-intelligence.md) records the original plan. Its
retrieval/connected-Assistant lanes are now part of the merged implementation. PDF intake, measured
real-model usefulness and independent operational acceptance remain subsequent work; the proposal
itself adds no capability.

The preceding [matter knowledge milestone](matter-knowledge.md) implements content search → exact
source inspection → saved evidence in draft #57 and explicit human evidence-backed notes in #58.
Their PRs own topic-head verification. The
[supporting research](../research/matter-knowledge-2026-11-03.md) and independent PDF comparison in
draft #56 remain inputs; PDF support is not implemented.

The preceding [Ace-informed workspace design](ace-workspace-design.md) applies the selected
Lightbound/Langdock direction across implemented destinations. Its
[delivery evidence](../ace-workspace-design-delivery.md) and draft PR #54 record the actual
presentation, pointer-race correction and verification scope.

The preceding [matter assistant and saved notes](matter-assistant-notes.md) binds each independent
question to explicitly selected exact document/extraction versions, retains validated literal
citations and supports explicit editable notes with immutable origin/source lineage.
[ADR 0061](../decisions/0061-matter-assistant-and-saved-notes.md) owns schema 18 and the shared
execution/accounting boundary. Complete topic-head checks and release evidence belong to its PR.

The [workspace design foundation](workspace-design.md), selected-cell assistance in draft #51 and
single-cell inspection/human save in draft #50 retain their original scope and evidence.

## Platform direction and parallel delivery

The [legal operating-system plan](legal-os-platform.md) is the active umbrella plan for coherent
firm/matter navigation, work products, knowledge, execution and integrations. It preserves the
implemented source/review kernel while sequencing visible end-to-end workflows. The
[self-host alpha plan](self-host-alpha.md) runs preflight/isolation, packaging and restore/upgrade
proofs as independently reviewable work. These are proposed workstreams with explicit implementation
gates; the completed milestone evidence below remains historical truth.

## Repository consolidation and next milestone

The [consolidation checkpoint](repository-consolidation.md) records all 45 original PR heads, the
independent DOCX diagnostics merge, historical self-host reconciliation and consistent pinned CI
action updates. Complete combined-source and post-merge `main` verification belong to its PR;
historical delivery records below keep their original scope.

The current [evidence-backed table-cell workflow](table-assistance.md) covers one explicitly
selected cell, an exact durable suggestion and human inspection/correction/save. Its plan preserves
separate review-case execution and table-owner boundaries. The selected-cell continuation follows
that verified workflow with frozen selection, existing shared dispatch budgets and independent
per-cell outcomes. No automatic answer save or provider send is authorized by source verification.

## Active platform slice: published criteria and documents to a review table

The `feat/published-criteria-review-workflow` continuation starts from draft #44 at
`82dee286cca360376aa49c8e814858335b69a91e`.
[ADR 0057](../decisions/0057-published-criteria-review-table-workflow.md) implements L3 of the
[Library plan](criteria-library.md): an ordinary authorized reader chooses an exact firm criteria
publication and exact document/extraction versions and creates a manual table. The criteria copy,
immutable origin, table, unanswered cells, paired receipts and outbox commit atomically through the
existing owner. Schema 14 and existing wire meanings remain intact.

The [Library guide](../library.md#create-a-review-table-from-a-publication) covers setup, bounded
selection, exact completion and uncertain-response/withdrawal recovery. Actual native and Compose
restart/upgrade/encrypted-restore consumers retain this workflow's lineage. Topic-head tests and CI
own current acceptance; no source checkpoint substitutes for those results. Broader workflow
composition, optional table assistance, legal research and integrations require their own complete
boundaries. Repository consolidation joins the independent DOCX diagnostics branch; native Word/firm
gates stay open.

## Previous platform slice: governed criteria publication and adoption

Draft #44 at `82dee286` implements explicit publisher policy, immutable source-free firm criteria,
withdrawal and exact matter adoption under
[ADR 0054](../decisions/0054-governed-firm-criteria-and-exact-adoption.md). Its clean-head quality,
283 integration and 294 browser scenarios, native recovery, original schema-13-to-14 Compose upgrade
and encrypted restore passed all 13 CI checks. Later continuations need their own evidence. That
synthetic verification does not establish independent firm operation or professional approval.

## Installation checkpoint: administrator pilot acceptance kit

The `feat/independent-admin-acceptance` continuation starts from draft #40 at
`30b6a25c7c42c220d0c01b86155dd04c44e17e88`. ADRs
[0051](../decisions/0051-independent-administrator-acceptance.md) and
[0052](../decisions/0052-encrypted-recovery-custody.md) define a private offline observation
collector, pinned recipient encryption and authenticated recovery. The package exposes the already
implemented principal/firm/identity controls, keeping revocation and restored-session invalidation
explicit.

No target firm, approved real tenant/TLS origin or independent operator has been supplied. This
slice prepares a future pilot; actual independent acceptance remains **pending**. Mechanical
verification uses owned synthetic data and private synthetic keys, without provider configuration,
deployment or confidential-data approval. See the
[delivery boundary](../administrator-acceptance-delivery.md) and
[operator kit](../../ops/self-host/compose/acceptance.md). Release signing, source/rights
compliance, capacity, support, real IdP/TLS and independent off-host/key recovery retain their
separate gates.

## Previous installation slice: Compose administration

The `feat/compose-admin-lifecycle` continuation starts from draft #39 at
`2b47cdd06412c4309084a9ea9468db33af005862`. [ADR 0050](../decisions/0050-compose-administration.md)
and the [administrator guide](../../ops/self-host/compose/README.md) define an immutable
Python-operated package, persistent captured ownership, explicit installation/identity/start/stop,
private backup, fresh restore and a same-schema-13 artifact switch. Package-tool source identity
remains separate from runtime-image source identity; the older and newer images both use the current
administrator adapter. This is not a previously supported Compose release or a schema-transition
upgrade.

Actual fresh-runner acceptance of the shipped interface, two distinct images, built-browser work and
retained-state restore passed the [recorded checkpoint](../compose-administration-delivery.md) at
`c773b1897dabf2a84e72d6d06adb5a7de201dd60`. Later heads require their own complete CI. The API
deliberately gains ordinary egress through a separate noninternal bridge and host-loopback
publication for externally administered TLS; the previous internal-only proof below retains its
measured scope. Ingestion, PostgreSQL and operators stay on the internal data network, and nested
parser network isolation is unchanged. Independent administrator signoff, real firm IdP/TLS,
encrypted recovery custody and confidential-pilot acceptance remain separate gates.

## Previous installation slice: container runtime and clean-runner verification

The current `feat/container-clean-host` topic starts exactly from draft #38 at
`4eecfff30e584630e4a9503655a58ee437c90176`. [ADR 0048](../decisions/0048-container-clean-runner.md)
adds fixed image contexts, immutable base inputs, retained OS notices, an explicit confined
container parser profile and separate build/verification VMs. The actual image must complete HTTPS
identity, built-browser work, restart and fresh-volume restore with no application source/dependency
mounts. [Delivery evidence](../container-release-delivery.md) separates local prerequisites from
exact-head container/browser CI; the [operator guide](../../ops/self-host/container/README.md)
defines the bounded rootful Linux amd64/AppArmor target. Arbitrary clean-host installation, Compose,
actual firm identity, encrypted recovery custody and confidential-pilot acceptance remain separate
gates.

## Previous installation slice: native runtime and recovery

The current `feat/self-host-release-assembly` topic starts exactly from draft #37 at
`8050fdd8f3c47f52104a48d39cd8f7d6f322b136`. [ADR 0047](../decisions/0047-native-release-recovery.md)
adapts the older self-host prerequisites to product schema 13, closes both newer API parser paths,
and adds an allowlisted native bundle plus actual artifact browser/restart and restore/upgrade
consumers. [Delivery evidence](../native-release-delivery.md) records the verification checkpoint;
[bundle](../../ops/self-host/bundle.md) and [recovery](../../ops/self-host/recovery.md) guides
explain reproduction and boundaries. Complete local quality (408 tests), integration (251), browser
(234), fresh artifact startup/restart and four-result restore/upgrade verification passed.
Clean-head artifact and remote CI evidence are recorded with the PR. No remote deployment or public
artifact publication is authorized by these proofs.

This is a native Linux artifact proof. OCI/Compose, clean-host administration, actual firm identity,
operator credential rotation, encrypted backup/key custody and supported confidential operation
remain open. The pinned schema-12 source is not a previous supported image. Broader DOCX/Word and
artifact approval/export gates are unchanged.

## Previous platform slice: manual review tables and criteria

The current topic implements [ADR 0046](../decisions/0046-manual-review-tables.md) on
`feat/manual-review-tables`, based exactly on draft #36 at
`4ded49068225cd2ead0d440fc75a9acb59ba5608`. It adds matter-local Review tables and Criteria library
within Reviews: frozen document/criteria identities, typed manual answers with own-row evidence,
version-bound human decisions, explicit locks, clear events and immutable history. Whole-table
authority includes every row and contributing criteria source. Migration 13 and 19 additive wire
schemas extend the existing application without a model account, dependency or service.

The [user guide](../review-tables.md), [implementation plan](review-tables.md) and
[31 October research](../research/manual-review-tables-2026-10-31.md) state the workflow and bounds.
[Delivery evidence](../manual-review-tables-delivery.md) records the complete local acceptance: 377
quality-gate tests, 210 integration tests and 234 browser tests passed, plus independent
implementation and scoped responsive visual review. Remote CI belongs to the pushed draft PR head.
Governed publication and optional automated population require separate designs after this manual
consumer. Document/Word and supported self-host assembly retain their existing gates.

## Previous platform slice: personal Tasks and My work

The delivered workspace slice follows [ADR 0045](../decisions/0045-personal-matter-tasks.md) and the
[29 October research](../research/legal-os-continuation-2026-10-29.md). It adds personal manual
tasks across matters, exact task links, due dates and explicit human status, with optional immutable
review subjects inheriting every input-source restriction. Revisioned writes, saved operation
receipts and uncertain-write reconciliation remain distinct from worker execution and document
approval. It is implemented on `feat/legal-work-tasks`, based on draft #35 at
`820f1cdd44b3d623911d1342b445b89a7b33dd1d`. [Delivery evidence](../personal-tasks-delivery.md)
records 357 quality-gate tests, 192 integration tests and 197 browser tests passing, plus
independent implementation and responsive visual review. Exact-head remote checks belong to the
draft PR.

The [bounded review tables and versioned criteria](review-tables.md) continuation is implemented on
the active topic above; governed Library reuse follows this manual consumer. Independent lanes
retain their own gates: fix broader document/Word acceptance before artifact approval/delivery, and
deliberately assemble the self-host schema/privilege/parser-consumer union before
install/restore/upgrade claims. Do not add inactive Agents, Research, Library or Connections
destinations as substitutes for those workflows.

## Latest topic checkpoint: broader DOCX and Word acceptance

The follow-up to draft #34 implements a reproducible owned corpus and actual confined-adapter
acceptance consumer, with a locked CI outcome matrix and exact native Word packets. All 65 cases are
measured across 52 originals: 12 validated preparations, 17 early source refusals and 36 clean,
unclassified mutation/reopen failures. Broader DOCX acceptance is blocked. Word on macOS is the
first native target; observations remain pending rather than inferred from package/text checks. See
[ADR 0044](../decisions/0044-docx-word-acceptance.md) and the
[acceptance guide](../../experiments/document-engines/acceptance-proof/README.md). No product
approval, export or runtime-profile expansion is part of this checkpoint. The
[delivery evidence](../docx-word-acceptance-delivery.md) records the measured scope, independent
review and remaining native acceptance gates.

## Latest topic checkpoint: candidate comparison and observations

The follow-up to draft #33 compares independently extracted final DOCX text with the exact frozen
proposal replacement. Append-only reviewer observations bind candidate bytes, proposal/source
versions, extraction provenance and comparison digest. The first observation freezes one comparison
per candidate; parser changes do not reinterpret its history. Reads remain readonly, and full-source
authorization precedes reads, replay and atomic snapshot/observation/outbox commits. See
[ADR 0043](../decisions/0043-candidate-comparison-observations.md). These are normalized-text
observations on private unapproved candidates; artifact approval/download, Word acceptance and
supported self-host assembly remain separate gates. Historical checkpoints below retain their
original measured scopes. The [delivery evidence](../candidate-comparison-delivery.md) records
verification, independent review and the remaining boundaries for this slice.

## Latest topic checkpoint: browser candidate preparation

The follow-up to draft #32 connects saved proposals to the opt-in durable worker: actual progress,
cancellation/reconciliation, version-bound history and private validation metadata. Exact uncertain
writes survive focus revalidation in memory; current authorization precedes all disclosures,
including execution availability and replay after execution is disabled. See
[ADR 0042](../decisions/0042-browser-candidate-preparation.md). Artifact approval/download, Word
acceptance and supported self-host assembly remain separate gates. The
[delivery evidence](../browser-candidate-preparation-delivery.md) records this slice. The historical
checkpoints below record their original measured heads rather than a merged release.

## Previous native checkpoint: 31 October 2026

The active branch continues the product/document stack and selectively adapts the older independent
self-host prerequisites onto schema 13. This is a reviewed source union; the historical PRs remain
unmerged and do not become a supported combined platform release. Current native artifact/recovery
proofs and the remaining container/pilot gates are recorded above.

| Track                   | Implemented or demonstrated                                                                                                                                                                                                                                                          | Next acceptance boundary                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Browser and review      | Matter directory and Overview/Files/Reviews; immutable originals/evidence; fidelity observations; manual/optional assessments and promotion; versioned proposals; durable private candidate preparation and comparison; personal Tasks/My work; manual tables and versioned criteria | Governed criteria publication and optional fenced population                                                                          |
| Document experiment     | Exact source binding, bounded saved/tracked proofs, confined adapter and durable product consumer; actual 65-case corpus with 12 validated preparations, 17 source guards and 36 bounded failures                                                                                    | Investigate the mutation/reopen failures and complete Mac Word checks; broader acceptance and artifact approval/export remain blocked |
| Independent operation   | Schema-13 native runtime/recovery, confined image proof, and synthetic shipped Compose install/two-image switch/fresh restore with captured resources                                                                                                                                | Firm IdP/TLS, encrypted custody, independent administrator and confidential-pilot acceptance                                          |
| Broader legal workspace | Owned object model and dependency plan                                                                                                                                                                                                                                               | Governed library, composable workflows, rights-cleared research, connectors and collaboration, each with a working completion path    |

Earlier foundation proof heads below are open, unmerged drafts; newer product checkpoints are
recorded above. These historical results must not be read as a combined current release: #25 at
`729d02b6f00ebdd4501eca87d9defb3de6933a8b`, #26 at `0d36d0410d11fad87254a22a06c97254c0473b1b`, and
#24 at `7278c7f7533aa47b3f46663dcbd317ea1cfcede0`. Their exact-head checks succeeded in the document
runs (historical run 40696324608), the product run for #25 (historical run 40696324417), the
descriptor run (historical run 40702747561) and the readiness run (historical run 40704316114). The
earlier billing/spending restriction is historical. These results do not test a merged union of the
two stacks or certify document editing, legal quality or a supported installation.

## Proposal DOCX target inspection

The follow-up above #28 brings a first read-only preparation prerequisite into the product. On a
current saved proposal version, **Inspect DOCX target** reproduces the exact original extraction,
checks full source/version/hash correspondence and resolves an ordinary main-body paragraph through
actual traversal provenance. It refuses unsupported structure, protection and generated boundaries;
identical paragraphs retain distinct paths. Every review input is authorized before parsing and
again before disclosure, including failure paths. No candidate, artifact or document write is added.
See [ADR 0037](../decisions/0037-proposal-docx-target-inspection.md).

Draft #29, based on #28, contains implementation `0503eab12b1c31e87f548aabbe95fcf97215e786` and
separate [delivery evidence](../proposal-docx-target-inspection-delivery.md). Full local checks, 153
integration results and 120 browser scenarios pass. It remains draft and unmerged.

The read-only confinement proof below establishes the next prerequisite. Confined mutation and
independent saved-byte validation must precede durable unapproved-candidate preparation with
immutable manifests, fencing, idempotency and recovery. The
[candidate plan](durable-document-candidates.md) remains the dependency-ordered delivery contract.

## Confined read-only Node/WASM adapter

The follow-up above #29 adds a separate experimental `linux-docx-node-wasm-v1` runner. Actual
compiled projections resolve all 14 eligible paths across four controls, with one header exclusion.
Fixed hostile controls exercise namespace/file/network restrictions, inherited descriptor closure
and kernel task/CPU/OOM limits, with kill/reap/empty/stopped-scope checks. It remains outside
application uploads and does not weaken the Python profile. See
[ADR 0039](../decisions/0039-confined-docx-runtime-proof.md).

Draft #30 contains implementation `0a5471f7bc4f4454c39679fce397f277625c3bc3` and separate
[delivery evidence](../confined-docx-runtime-delivery.md). Local repository checks, nine policy
tests and 26 Node proof tests pass; its new remote checks were pending at this checkpoint. PR #29's
Workbench and browser checks both passed on its unchanged head.

The final #30 head `0d053da43e549e2d459008a92581bfdbf7f798e3` passed Workbench/browser checks
(historical run 40783152555) and both document jobs (historical run 40783152627). The follow-up
below adds confined mutation and final-byte validation. Runtime/profile digests and passing
synthetic controls do not adopt an engine or establish a supported installation.

## Confined literal mutation and final-byte validation

The follow-up above #30 composes three separate process lifecycles: fixed Node raw mutation/save,
independent confined Python derivation and strict validation, then a fresh confined Node reopen of
the exact final bytes. The complete local matrix passes four no-op saves and seven untracked literal
edits. All eleven raw declaration refusals and V1's 8/11 result remain visible; unchanged V2
validation and fresh final-byte reopens pass 11/11. Source projection payloads, exact requests,
raw/final bytes, ordered transform receipts and final projections are separately bound. No product
candidate record, Apply, approval or download is added. See
[ADR 0040](../decisions/0040-confined-literal-candidate-proof.md).

Draft #31 contains implementation `273338029405770c22d1cc3fcde47ca253299989` and separate
[delivery evidence](../confined-candidate-delivery.md). Full repository checks, nine Python/41 Node
candidate controls, eleven complete candidate pipelines and the thirteen Python/29 Node read-only
regression controls pass locally. New remote checks were pending at this checkpoint.

Next: durable unapproved-candidate preparation with immutable manifests, fenced attempts,
idempotency, current authority at execution/commit and cancellation/crash recovery. Tracked final
delivery, broader document and Word acceptance remain separate gates in the
[candidate plan](durable-document-candidates.md).

## Compiled live-session mapping (D2)

Draft #25, based on #23, proves the narrow modified-source bridge through an actual
Release/profiled-AOT WASM and TypeScript build. The four original controls retain 15 independently
resolved source anchors: 14 main-story bindings pass and the header remains outside the supported
profile. Private engine handles remain local to the owning session. This leaves D1's separate
published-runtime no-go unchanged; it adds no product dependency, editor, saved candidate or export
action. See the [delivery evidence](../docx-live-session-proof-delivery.md) and
[ADR 0031](../decisions/0031-live-session-structural-mapping.md).

## Saved-candidate preservation (D3): bounded profile passed

The [saved-candidate follow-up](../../experiments/document-engines/saved-candidate-proof/README.md)
now produces and reopens eleven owned outputs using the unchanged compiled engine. The retained
[result](../../experiments/document-engines/saved-candidate-proof/results/saved-candidate-proof.json)
records **0/11 raw strict passes**: the engine changes XML declaration encoding-label casing. A
separate bounded adapter restores only the verified declaration label bytes; raw outputs, refusals
and transform receipts remain visible, and the independent strict checker is unchanged.

After that transform, the unchanged exact-attribute **V1 remains blocked at 8/11**: the formatted
numeric replacement, cross-run replacement and deletion add `xml:space="preserve"` on touched text
leaves. This is an attribute-policy mismatch, not evidence of formatting loss or changed run
topology. The three V1 positive cases remain failures in its separate results.

The explicit **V2 touched-leaf whitespace profile passes all eleven cases**: four whole-package
no-op saves and seven literal edits. It predicts and requires `xml:space="preserve"` only on the
intersected original text leaves, refuses ambiguous original whitespace, and retains exact checks on
run topology, properties, unrelated attributes and outside-target package content. No blanket
attribute ignore, target repair or engine source patch is used. All outputs receive independently
resolved fresh offline identities and reopened exact bindings. The local complete runner exits 0
with 27 Python and 14 Node cases, including actual compiled-WASM controls; this is bounded
experimental evidence, not Word compatibility or general editor acceptance. See
[ADR 0033](../decisions/0033-saved-literal-candidate-proof.md).

Implementation is `d0427d319e1e876580e40bd337909eb6aef6eb9a`; the
[delivery record](../docx-saved-candidate-proof-delivery.md) records full local checks, repeat-run
evidence, all fifteen inspected render pages and the current remote-CI limit.

The tracking follow-up below now supplies the next bounded technical proof. Product persistence,
approval/download, Word compatibility and engine adoption remain open; no Apply or export is added.

## Scoped tracked batches (D4)

The [tracked native-batch proof](../../experiments/document-engines/tracked-batch-proof/README.md)
adds six owned controls above #27: absent tracking, bare on, explicit false, explicit true and two
protected variants. Four editable sources each pass create, accept-new and reject-new: twelve
independently checked outputs. Two protection refusals remain outside that positive denominator. All
sources carry inherited insertion/deletion history by the same author as the new batch; every
inherited native carrier remains exact. Decisions use part/family/QName/native keys and current
registry checks, never author filtering or blanket resolution.

Raw outputs and receipts remain separate from explicit declaration/settings derivation. The bounded
settings adapter restores only the source tracking subtree or absence after proving unrelated
settings unchanged. Final checks independently construct the complete expected target and compare
all outside-target package content. A tracked paragraph is deliberately outside the plain
projection; only accepted/rejected outputs receive fresh plain bindings. Receipts address exact raw
bytes; approval of final derived artifacts is not implemented. See
[ADR 0035](../decisions/0035-tracked-native-batch-proof.md).

Implementation is `ef33331467f854a3a67e2a4a5bf2bd2335f36a54`; the
[delivery record](../docx-tracked-batch-proof-delivery.md) records sequential full checks, 29 Python
and 11 Node experiment cases, repeat execution, all eighteen inspected render pages and the earlier
concurrent timeout failures. Current-topic CI is pending at that local checkpoint.

Parent #27 at `f82342e52be33e2e6392474b7d63c179697c50e9` now has all four exact-head jobs green in
product/browser CI (historical run 40711777633) and compiled proof CI (historical run 40711777437).
It remains an open unmerged draft; this does not test a union with the separate self-host stack.

Next use the [unapproved-candidate plan](durable-document-candidates.md) to connect the proven
technical profile to exact reviewed proposal versions. Confinement, source-binding authority,
immutable final-byte receipts, fencing, revocation and recovery precede a working user action.
Word/browser, broader editing matrix and distribution acceptance remain independent gates.

## Structural editing first gate (D1)

Draft PR #23, implementation `8d29c2ff8239874554d5e78065cd34e6036ad8f9`, records the first exact
structural targeting proof above #21. Four owned controls yield 15 verified source anchors, with
zero verified live-engine bindings. The pinned engine capability is **no-go**; no engine mutation,
save or candidate is attempted. The independent validator and actual-runtime tests reproduce that
outcome. See [delivery evidence](../docx-structural-proof-delivery.md),
[ADR 0029](../decisions/0029-structural-docx-proof.md) and the
[pinned-source research](../research/docx-structural-targeting-2026-10.md). The full editing matrix,
application candidate path and Word gates remain open.

The parallel draft #22 above #20 adds strict file-backed composition secrets for the API, workers
and read-only preflight. Its local full checks, 159 integration and 69 browser tests pass. It is an
installation prerequisite; no container runtime is available to establish clean-machine
image/Compose acceptance. Both stacks remain unmerged. CI was blocked by the account
billing/spending restriction at that checkpoint; the current checkpoint above records later
exact-head runner success.

## Source-bound proposals (P1)

Draft PR #21, implementation `31ac0a89d61bc248c0e4eb7e5c91242f6045ed28`, adds the finding entry and
review-wide Edit proposals workspace, immutable exact targets, replacement versions,
version-specific decisions and safe retry receipts. It is stacked on #19 at
`1cf882ec77ac46193d3a09b429dc1e4659573bb0`. See the [feature guide](../edit-proposals.md),
[ADR 0027](../decisions/0027-source-bound-edit-proposals.md) and
[delivery evidence](../source-bound-proposals-delivery.md) for actual scope, validation and visual
limits. Proposal acceptance does not apply an edit or approve a DOCX.

Parser isolation is an independent draft PR #20 on #18, with its own runtime evidence. It is not
transitively included in P1. Both drafts remain unmerged. At that checkpoint the user requested
local completion with CI pending after GitHub's billing refusal. Later #26 and #24 checks establish
their specific Ubuntu runner acceptance, including the descriptor correction; they do not establish
a supported self-host installation or add it to the product stack.

## Platform workspace (W1)

The [platform direction](legal-os-platform.md) is recorded in draft PR #17, planning commit
`07a5307f72e91e6730f833297d40411cae8c6da3`, on the prior admission head
`0e4450278d73f8690858f0414275b7cc3152e2ba`. The first implementation is draft PR #19, implementation
commit `9f38f4d7cfe9eb80f222f40fe586451798220756`, on that exact planning head. Implementation and
this delivery record use separate commits; the draft stack remains unmerged.

All matters now filters and opens actual authorized matters. A matter Overview resumes saved files,
reviews and subject-owned ingestion work; Files and Reviews retain their existing working surfaces.
Native links, browser history, exact object selection and legacy URLs share one explicit location
model. A denied exact source remains unavailable until the user selects another readable source; a
review URL identifies the current case, not a frozen revision. See the
[workspace guide](../workspace.md) and [ADR 0025](../decisions/0025-matter-home.md).

The additive no-store home read returns authorized totals and at most five recent records per set
from one SQL snapshot. Complete review input restrictions, current subject job scope and the
existing review identity/canonical digest validator survive the projection. There are no new tables,
migrations, dependencies or generic resource registries. Main content revalidates before
redisclosure; changed subjects discard private drafts even with shared source access. Open matter
forms temporarily close while authority is unknown, preserve same-subject fields and fence obsolete
completions without claiming an already-sent write was rolled back.

Verified locally on 28 October 2026 with pinned Node 24.22.1: `pnpm check` passes 159 compiled Node
tests, 83 script results, 16 web tests, 12 Python extraction tests and 66 generated schemas.
`pnpm test:integration` passes 137 results with zero skipped in a fresh disposable PostgreSQL
cluster. Both isolated browser profiles complete successfully with recorded exit 0: 79 manual and 15
configured-assessment cases across built CSP, Vite and forwarded localhost, with zero retries or
skips. The manual profile includes test correction `caea8db`; the assessment profile uses the same
unchanged production implementation. Exact-final-head hosted checks, including the combined
`pnpm test:browser` entrypoint, are tracked by PR #19.

The first hosted run on `9f38f4d` exposed a test-attribution race: its denial waiter captured a late
200 from Reviews' earlier authorized source read. The fresh Files request correctly returned 404.
Corrective commit `caea8db` waits for completed review reauthorization and binds the assertion to
the request started after revocation, with six independent built/Vite repetitions passing and no
status filter, timeout increase or retry. A prior local combined invocation reported all 94
scenarios passing but returned 143 afterward, with its external termination origin undetermined;
that invocation is not counted as a successful command. Fresh individual cohort exits and hosted
verification are recorded separately.

The new browser cases cover directory filtering, exact continuation/new-tab/reload, history and
within-matter drafts, restricted counts, failed/late home reads, session loss, same-source identity
switches, stale document-list selection, new-review/Cancel URLs, pending modal rechecks and
committed old-account creation responses. The earlier source-authorization regression now checks the
explicit unavailable target rather than automatic fallback, preserving hidden-DOM eviction and
adding explicit recovery into a readable source. No timeout, retry or skip was introduced. Real HTTP
regressions cover bounds, full source lineage, colleagues/foreign firms, review integrity and API
restart. All fixture data and database/process lifecycles are owned; the persistent development
database is untouched.

Independent review of the actual staged frontend/browser and backend/contract diffs is clear. Fresh
visual reviewer and documenter roles returned **ship** for the six captured directory/overview
viewports at 1440/768/390px. The
[bounded finish record](../../apps/web/.impeccable/platform-workspace-finish.md) keeps uncaptured
states, the phone processing/footer boundary, unavailable authenticated stock inspector and
pre-existing design-sidecar drift explicit. Root design files remain preserved; the available
generic sub-agent harness supplied the independent roles. This is not whole-platform, legal/model
quality, Word fidelity or supported-installation acceptance.

The independent self-host lane is draft PR #18, commit `8668869986fd98a926fd3255c8e2b1f738cacb33`,
on the same planning head `07a5307`. Its worktree adds a read-only database/role preflight, never
repairs or migrates, and preserves original migration SQL/checksums. Local checks pass 163 compiled
Node, 83 script, 13 web and 12 Python tests with 65 schemas; isolated integration passes 144/144.
Both hosted jobs pass on that exact head in Checks (historical run 40675130892). Those are that
branch's results, not a test of the unmerged combination with W1. Both parallel branches add an ADR
index entry; retain both entries during authorized integration/retargeting and rerun the combined
checks. No merge, deployment, provider send, real-account or client-data acquisition is included.

## Current evidence

The source/evidence workspace, durable ingestion, persisted sessions and human review workflow are
implemented. [ADR 0012](../decisions/0012-evidence-backed-reviews.md) records the manual review
boundary: immutable inputs/findings, current complete-source access, revision checks and attributed
decisions. Cases accept up to eight sources and a supplied plain-text playbook. The optional
[assessment backend](../assessments.md) now validates generated results and supports human
promotion. Its [browser experience](../assessment-review.md) now supports criteria, processor
disclosure, saved progress, exact assessment inspection and human promotion. Review snapshots,
document edit proposals and Word artifacts remain planned.

At the browser milestone, the [suite](../development.md#browser-regression-suite) passed 21 Chromium
cases across built CSP, Vite and forwarded localhost, with nine browser-controller lifecycle cases
and 77 PostgreSQL/HTTP results. Both hosted jobs are green on browser milestone head `2397916` in
Checks (historical run 40414575819). These are bounded synthetic engineering results, not
legal-quality or production acceptance.

The durable execution milestone passed `pnpm check` with 113 compiled Node tests,
`pnpm test:integration` with 111 results and `pnpm test:browser` with the same 21 Chromium cases,
verified locally on 27 October 2026. The 33 additional unit/contract cases and 21 additional
integration results cover manifests, dispatch/receipt recovery, budget holds and current authority.
Separate real worker processes are killed at claim, dispatch intent and receipt storage. These tests
establish no live-provider conformance or assessment quality.

The validated assessment backend (C) passes `pnpm check` with 145 compiled Node tests, 18 script
results, five browser-selection cases and 12 Python extraction tests; `pnpm test:integration` passes
124 results with zero skipped; `pnpm test:browser` passes all 21 Chromium cases. Verified locally on
27 October 2026 against implementation commit `ebac5d2`, with independent final-diff review clear.
The 32 additional compiled cases and 13 additional integration results cover exact request/context
binding, verified TLS, malformed/refused/incomplete output, evidence and provenance, atomic
publication, receipt-only recovery and promotion CAS/idempotency. Generated spans retain complete
source restrictions through old evidence routes and cannot be laundered into another review.

The actual optional worker executable is tested against owned loopback HTTPS and fresh PostgreSQL;
no live model account, client documents, deployment or development database mutation is involved.
These engineering results establish neither actual account controls nor legal usefulness. Exact-head
hosted checks are recorded on draft PR #8.

The browser assessment experience (D) passes `pnpm check` with 148 compiled Node tests, 19 script
results, five browser-selection cases, 12 Python extraction tests and 57 checked generated schemas.
Fresh PostgreSQL/HTTP integration passes 124 results with zero skipped. The full isolated browser
command passes 40 Chromium cases: 25 manual and 15 configured-assessment cases across built CSP,
Vite and forwarded localhost. Verified locally on 27 October 2026 against implementation commit
`093c6de`, with independent final staged-diff review clear. The added cases use the actual optional
worker and owned verified TLS processor; they cover criteria/roles/disclosure, progress,
cancellation, reload, exact evidence, promotion conflicts/acknowledgements and source/session
revocation. A real processing-only revocation also proves that rejected disclosure preserves
readable manual drafts.

Independent visual review returned **ship** for configuration, published inspection and the open
promotion editor at desktop, tablet and phone sizes. Active/error/recovery states retain functional
test coverage; their rendered appearance was not accepted by that visual packet. The optional
authenticated design probe produced diagnostics but its instrumentation conflicted with built CSP;
it is not a passing inspector test. See the
[bounded visual record](../../apps/web/.impeccable/assessment-review-finish.md). Exact-head hosted
checks are recorded on draft PR #9.

The first measured-acceptance tooling (E1) is implemented in draft PR #10, implementation commit
`b2644a7`. The [offline experiment](../../experiments/model-review/README.md) contains ten owned
synthetic public-development cases and nineteen literal contractual criteria. Its 108 deterministic
probes use the production planner, protocol decoder and exact evidence validator; they are authored
outputs, not model inferences. The documented package command passed and two runs produced
byte-identical report files. Repository checks pass with 148 compiled Node tests, 27 script results
(eight new acceptance groups), five browser-selection tests, 12 Python extraction tests and 57
checked schemas. Independent actual staged-diff code and research/documentation reviews are clear.

E1 changes no production API, browser, persistence, prompt or dependency. Preparation and private
receipt inspection bind the corpus, source/compiled implementation, exact request and processor
configuration; imported permission references and timing/cost remain unverified operator reports.
Unknown values remain null, raw payloads stay out of reports, and account/legal acceptance remains
pending. Eight primary references and the later qualified-review protocol are recorded in the
[evaluation research](../research/assessment-evaluation.md). PR #10 tracks exact-head hosted checks
separately; local E1 checks do not replace integration or browser evidence.

Qualified-review collection and descriptive scorecards (E2) are implemented in draft PR #11,
implementation commit `69eed3a`. The
[private collection guide](../../experiments/model-review/review-scorecards.md) documents frozen
references, scoped reviewer declarations, complete private packets, two independent original
submissions and separate third-person adjudication. Scorecards retain missing/failed outputs,
incomplete ratings, original agreement, unresolved disagreements, model abstentions and unknown
effort. Exports omit private identities and text; content hashes establish consistency, not
authenticated authorship or chronology. These tools use the existing public development cases; fresh
private release cases remain separate.

Verified locally on 27 October 2026: `pnpm check` passes 148 compiled Node tests, 42 script results
(15 new review/scorecard groups), five browser-selection tests, 12 Python extraction tests and 57
checked schemas. The documented `pnpm assessment:review --help` command passes, and behavioral tests
exercise all six CLI verbs. Independent actual staged-diff implementation and methodology reviews
are clear. PR #11 tracks exact-head hosted checks separately. E2 changes no production API, browser,
persistence, prompt or dependency; real qualification, reviewer participation, processor/account
controls and legal release acceptance remain unverified or unassessed.

Private normalized-text case ingestion and binding (E3) are implemented in draft PR #12,
implementation commit `a824df4`. The
[private case guide](../../experiments/model-review/private-cases.md) records strict ingestion,
exact input JSON identities, provenance/use declarations, sealed case versions and full
supplied-inventory binding. Explicit private v2 preparation, reference plans and observations feed
the existing reviewer collection without applying public-fixture rights or provenance. Historical
private validation ties source bytes, complete context segments, warnings and scope together.
Inventory checks reject duplicate logical case versions, artifact aliases, declared families and
exact nonempty source-text overlap across development/release roles within the supplied map.

Verified locally on 27 October 2026: `pnpm check` passes 148 compiled Node tests, 51 script results
(nine new private-case groups), five browser-selection tests, 12 Python extraction tests and 57
checked schemas. The documented `pnpm assessment:cases --help` command passes. New tests exercise
ingestion/preparation/receipt inspection and the complete private review CLI journey; the existing
23 public acceptance/collection groups also pass. Independent actual staged-diff implementation and
methodology reviews are clear. PR #12 tracks exact-head hosted checks separately. E3 adds no
production API, browser, persistence, prompt or dependency changes. No actual private data was
acquired; original-document verification, rights, holdout independence, account controls and legal
acceptance remain unverified or unassessed.

Private DOCX original ingestion and extraction reproduction (E4) are implemented in draft PR #13,
implementation commit `8c9e734`. The
[DOCX evaluation guide](../../experiments/model-review/docx-cases.md) records pinned originals,
private content-addressed retention, separate original/extraction seals and mechanical verification
receipts. Ingestion runs the actual unchanged bounded extractor twice; preparation, receipt
inspection and private plan/packet preparation reread stored originals and reproduce exact
text/warnings under the recorded code/runtime. Original digests and extracted-text digests remain
distinct through the production manifest, context and evidence. Historical collection/scoring
validates frozen records without claiming a fresh verification. Earlier public and normalized-text
case formats retain their semantics.

Verified locally on 27 October 2026: `pnpm check` passes 148 compiled Node tests, 60 script results
(nine new DOCX groups), five browser-selection tests, 12 Python extraction tests and 57 checked
schemas. The documented `pnpm assessment:cases --help` command passes. Tests cover real multi-source
DOCX extraction, Unicode, changed original packages with identical text, private retention, changed
or absent originals, malformed archives, stale extraction/runtime bindings and the complete offline
CLI/review journey. All 32 existing acceptance/private-review groups also pass. Independent actual
staged-diff implementation and methodology reviews are clear. PR #13 tracks exact-head hosted checks
separately. E4 changes no production API, browser, persistence, prompt, parser or dependency. Actual
case acquisition, human extraction fidelity, intended revision-state review, rights, holdout
independence, account controls and legal acceptance remain separate and unaccepted.

Human extraction fidelity tooling (E5) is implemented in draft PR #14, implementation commit
`086f40a`. The [human fidelity guide](../../experiments/model-review/extraction-fidelity.md)
documents private folders containing exact DOCX/text/warnings and blank scoped review sheets.
Collection rereads pinned material and preserves reviewer application/view, coverage, eleven checks,
private findings and exact extraction anchors. Derived outcomes retain partial, sampled, excluded
scope and discrepancies. Multiple declared reviewers/scopes retain separate originals. Optional
assessment packet v2 attachments expose the observations and separate aggregate summaries, without
changing assessment metrics, admitting a source automatically or rewriting E4 mechanical records.

Verified locally on 27 October 2026: `pnpm check` passes 148 compiled Node tests, 69 script results
(nine new fidelity groups), five browser-selection tests, 12 Python extraction tests and 57 schemas.
The documented `pnpm assessment:fidelity --help` command passes. New tests cover actual private
bundles, exact original/text/warning bindings, private IO, scoped findings, historical summaries,
all three CLI commands and assessment packet compatibility without legal promotion. All 41 earlier
acceptance/private-review groups also pass. Independent actual staged implementation and
method/documentation reviews are clear. PR #14 tracks exact-head hosted checks separately. No
production UI/API, persistence, prompt, parser or dependency changes are included; actual human
participation, identity/qualification verification and legal/account acceptance remain separate.

The authorized web fidelity workspace (E6) is implemented in draft PR #15, implementation commit
`4e4878a`. The [web review guide](../extraction-fidelity-review.md) and
[ADR 0023](../decisions/0023-web-extraction-fidelity.md) describe the isolated approximate DOCX
preview, exact extraction, scoped feature checks, literal UTF-8 discrepancy anchors and
authenticated append-only observations. Wide screens show paired panes; narrow screens use pane
controls with fit-width and 100–200% preview zoom. Current source authority controls workspace
reads, writes and idempotent receipt replay. Review records remain separate from offline E5
artifacts and private-case admission.

Verified locally on 27 October 2026 with the pinned Node 24.22.1 runtime: `pnpm check` passes 157
compiled Node tests, 71 script results, 13 web unit tests, 12 Python extraction tests and 64
schemas. `pnpm test:integration` passes 133 results with zero skipped in a fresh disposable
PostgreSQL cluster. `pnpm test:browser` passes 63 Chromium cases with retries disabled: 48
source/manual and 15 assessment cases across built CSP, Vite and forwarded localhost. These cover
actual rendering and retained-byte downloads, save/reload, partial Unicode findings, uncertain-write
recovery, revocation, late responses and hostile preview inputs. An emission-based lint regression
rejects inline-only type imports that would initialize the server compiler in a browser.

Independent actual staged-diff implementation, renderer and documentation reviews are clear. Fresh
visual review returned **ship** only for the six captured top-comparison and upper scope-form views
at desktop, tablet and phone widths. The
[bounded finish record](../../apps/web/.impeccable/extraction-fidelity-finish.md) preserves
uncaptured states, accepted typography advisories and the unavailable authenticated stock-inspector
boundary. PR #15 tracks exact-head hosted checks separately. Preview rendering is not Word fidelity
proof, editor adoption, reviewer qualification or legal acceptance. No client material, provider
send, deployment or development-database migration is included.

## Web fidelity admission (E7)

The next boundary connects complete authorized web fidelity exports to the existing sealed private
DOCX evaluation cases. [ADR 0024](../decisions/0024-web-fidelity-admission.md) and the
[operator guide](../../experiments/model-review/web-admission.md) define exact source-role binding,
actual original/extraction reproduction and explicit admit/defer/reject decisions. The optional E2
packet v3 path requires an admitted exact case version for every DOCX case in its plan. Earlier
packet protocols retain their meanings. There is no parallel web evaluation-case registry.

The current [competitor/workspace comparison](../research/legal-workspaces-2026-10.md) reviews
Harvey and Legora's official current product evidence and publicly shown UI. It recommends a
matter-centred artifact workspace, focused evidence inspection and visible task state. The largest
next professional deliverable is review → targeted proposal → approval → real tracked-change DOCX;
supported independent installation and a user-scoped Microsoft/DMS proof remain parallel gates.
Vendor product scope and images do not establish measured quality or implemented parity here.

Implemented in draft PR #16, implementation commit `43ea961b7f81ac3cab51b8d6fc516187c4e17ce7`, on
`feat/web-fidelity-admission`. It is stacked on the still-draft, unmerged PR #15 head
`521142892c1749a6a2b97368c1a55071d4d3f2a6`. Implementation and this delivery record use separate
commits; exact-final-head hosted checks are tracked by PR #16.

Verified locally on 28 October 2026 with pinned Node 24.22.1: `pnpm check` passes 159 compiled Node
tests, 83 script results (12 new web-admission groups), 13 web tests, 12 Python extraction tests and
65 generated schemas. `pnpm test:integration` passes 134 results with zero skipped.
`pnpm test:browser` passes all 69 Chromium cases with retries disabled: 54 manual and 15 assessment
cases across built CSP, Vite and forwarded localhost. The documented
`pnpm assessment:admission --help` command passes. All tests use owned synthetic inputs and
controller-owned disposable databases; the existing development database is untouched.

Final-head CI exposed an ambiguous pre-existing assessment setup selector: a ready source and its
still-visible extraction-cancel control both matched the filename. The separately committed browser
correction targets exact filename content inside the ready-source list. Four controlled helper
regressions across built/Vite projects cover overlapping controls, similar/metacharacter filenames,
region scope and preserved duplicate-name ambiguity; they are helper tests, not extra product-flow
or CSP claims. Production behavior, retries and timeouts are unchanged. Full repository and browser
verification is rerun after the correction; integration evidence above remains from the unchanged
production implementation.

The new offline tests exercise the actual parser, admission CLI and E2 packet/sheet/collection/score
CLI journey. They reject metadata-only original substitutions with identical extracted text, changed
Unicode/parser/configuration/warnings, missing/duplicate/cross-matter source mappings, stale case
context and non-positive decisions. They retain whole partial, sampled, excluded and discrepant
histories, reject oversized combined admissions without truncation, and preserve earlier E2 packet
meanings. Historical validation requires frozen consistency rather than a current parser rerun.

Independent reviews of the actual staged production/browser and offline diffs are clear. The offline
review identified a tooling-provenance gap; the final implementation fingerprints the imported
production fidelity validator's source and compiled bytes, with a CLI regression checking those
hashes. Fresh visual reviewer and documenter passes accepted the prepared export region at
1440/768/390px; the [finish record](../../apps/web/.impeccable/web-fidelity-admission-finish.md)
keeps uncaptured states, unavailable authenticated stock-inspector evidence and the pre-existing
stale sidecar explicit. This does not establish legal quality, current offline authority, rights,
reviewer qualifications or processor permission. No provider send, migration, deployment, public
release or actual private-case acquisition is included.

## Next product milestone

Continue the [Library sequence](criteria-library.md): L1 discovers existing authorized matter
criteria and inspects exact versions; L2 adds deliberately governed source-free publication and
cross-matter adoption with an actual schema-transition/recovery proof; L3 composes one deterministic
workflow from those real commands. Diagnose the measured DOCX failures in parallel under unchanged
guards and validators. Actual firm, native Word and legal/account acceptance remain external gates,
rather than a reason to stop the useful manual workspace.

The preceding infrastructure slice is explicit Compose administration under
[ADR 0050](../decisions/0050-compose-administration.md); actual shipped-package install, artifact
replacement and fresh restore passed the
[recorded synthetic checkpoint](../compose-administration-delivery.md). See the
[administrator guide](../../ops/self-host/compose/README.md) for its changed API network boundary
and retained firm-operation gates. It follows confined image verification under ADR 0048, the native
assembly/recovery proof under ADR 0047 and bounded tables and reusable criteria under ADR 0046 and
personal Tasks/My work under ADR 0045. Governed reuse and optional automated population follow those
manual consumers. The older D1–D4 and proposal sections above remain measured history. Later ADRs
0041–0043 implement the durable product candidate consumer and its browser preparation, comparison
and human observations. Those private unapproved candidates do not establish general editing or
artifact approval. ADR 0044's broader corpus is blocked, and native Mac Word is unrun. Investigate
those concrete failures and collect native evidence before a separately specified approval/download
boundary. Extraction offsets alone never authorize an OOXML edit. See the independent
[document gates](document-editing-gates.md).

The older self-host stack ends at #24, building on #26's inherited-descriptor correction and earlier
preflight, isolation and secret-file prerequisites. ADR 0047 deliberately adapts those prerequisites
to the current product schema and parser consumers, with a native runtime and populated recovery
rehearsals. Continue container, clean-host, operator and confidential-pilot acceptance under the
[self-host gates](self-host-alpha.md). API/database readiness does not establish worker, IdP,
provider or whole-installation readiness.

Continue measured acceptance (E) for [configured, evidence-backed AI review](assisted-review.md).
A–D implement the bounded contract/amendment workflow, up to ten explicit criteria, one authorized
processor, saved progress, immutable assessment/evidence and human promotion into the existing
finding/decision workflow. Real-account controls and qualified legal usefulness remain unaccepted.

These are gates toward the [complete reviewed-DOCX workflow](../first-slice.md). The full platform
direction remains research, drafting, negotiation, collaboration, knowledge and independent
operation. This milestone builds their shared processing/result boundary.

| PR boundary               | Observable exit                                                                                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A — processing permission | Implemented: default-deny policy, audited operator grant/revoke, catalog fingerprint and review preflight. No inference disclosure.                                                               |
| B — durable review runs   | Implemented infrastructure: immutable manifests, atomic queue/outbox, budget holds, journal/receipts, bounded worker and fenced recovery. Normal enqueue remains disabled.                        |
| C — validated assessments | Implemented backend: optional HTTPS adapter, versioned API, exact evidence, immutable results and atomic human promotion.                                                                         |
| D — review experience     | Implemented: criteria/disclosure, saved progress/cancel/reconciliation, assessment/evidence inspection and editable human promotion; expanded browser CI.                                         |
| E — measured acceptance   | E1–E7 evidence, collection, private cases, DOCX reproduction, browser fidelity and explicit admission tooling implemented. Actual account controls and qualified legal usefulness remain pending. |

Continue E with actual qualified reviewer participation, fresh private release cases and controlled
account evidence. Before any release comparison, have the relevant legal lead fix the reference
annotations, rubric, adjudication and acceptance thresholds; use the E2 collection protocol without
inventing legal sign-off. E3 supplies normalized-text ingestion and E4 adds retained DOCX originals
and mechanical extraction reproduction. E5 now records scoped human comparison; actual permissioned
case acquisition, reviewer participation and intended revision-state inspection remain separate.
Separate deterministic protocol evidence, actual account controls/connectivity and qualified
UK/Ireland legal usefulness. A real run requires an explicitly approved processor/account, synthetic
inputs and a defined spend limit. No credential or real provider belongs in CI; engineering green
does not authorize a send or establish legal quality. Keep uncertainty, unsupported conclusions and
lawyer correction time visible in the acceptance record. Do not invent legal-quality thresholds
without a qualified reviewer.

The [processing operator guide](../processing-permissions.md),
[durable execution guide](../durable-review-execution.md) and [assessment guide](../assessments.md)
record A–C; the [browser guide](../assessment-review.md) and
[ADR 0017](../decisions/0017-browser-assessment-review.md) record D;
[ADR 0018](../decisions/0018-assessment-acceptance-evidence.md) records E1,
[ADR 0019](../decisions/0019-qualified-review-collection.md) records E2,
[ADR 0020](../decisions/0020-private-evaluation-cases.md) records E3,
[ADR 0021](../decisions/0021-private-docx-ingestion.md) records E4, and
[ADR 0022](../decisions/0022-human-extraction-fidelity.md) records E5,
[ADR 0023](../decisions/0023-web-extraction-fidelity.md) records E6, and
[ADR 0024](../decisions/0024-web-fidelity-admission.md) records E7. ADR 0016 makes C's explicit
`/api/v2/` compatibility boundary authoritative over earlier planning proposals; D adds named reads
and an optional start precondition while preserving C's bodies. Keep coupled contracts, migrations,
generated output and consumers in the same PR; do not create empty packages or a general agent
framework.

Run the isolated [DOCX preservation proof](document-editing-gates.md) and the independent
[installation prerequisites](self-host-alpha.md) in parallel. Expand the editor matrix only after
saved/reopened candidate and tracking invariants pass. Tasks/My work can proceed from useful
reviews/proposals once their authorized reference and lifecycle contracts are agreed; later rows of
the platform plan are not globally serial. Actual Word, firm identity, processing-account controls
and vendor access retain their own acceptance gates. Connector access discovery can proceed without
claiming a working integration or sending requests on a firm's behalf.

## Git operating status

This section describes the original private staging repository. The initial foundation baseline is
commit `886ee40`; the review milestone uses `feat/evidence-backed-reviews` and draft PR #1. Its
checks record the first hosted validation of the feature branch. Browser automation is draft PR #4,
based on PR #1. Both remain unmerged as of this planning checkpoint.

The planning change is draft PR #5, based on #4. Draft PR #6 implements processor permissions on #5.
Draft PR #7 implements durable review execution on `feat/processor-permissions` at `fa3a2c4`. These
remain unmerged; the execution implementation and delivery-evidence update use separate commits on
`feat/durable-review-execution`.

Draft PR #8 adds validated assessments on `feat/durable-review-execution` at
`b7f5d5aa85ca6ed009fa2813c2ff1f8e44d7cb96`. Its topic branch is `feat/validated-assessments`;
implementation and delivery evidence use separate commits. All these draft PRs remain unmerged.

Draft PR #9 adds the browser review experience on `feat/validated-assessments` at
`e3dce262fbc173cc0e42ec81f772c98728605b9d`. Its topic branch is `feat/browser-assessment-review`;
implementation and delivery evidence use separate commits. It also remains draft and unmerged. No
development database, real-provider account or deployment is part of this milestone's acceptance.

Draft PR #10 adds offline acceptance tooling on `feat/browser-assessment-review` at
`63b965076a791076851ee724fcefa56856ad02c9`. Its topic branch is `feat/assessment-acceptance`;
implementation and delivery evidence use separate commits. It remains draft and unmerged, with no
live-provider send or qualified legal acceptance included.

Draft PR #11 adds private review collection and descriptive scorecards on
`feat/assessment-acceptance` at `94dac6b264847e97e89fe5ae253ca5146fd2b637`. Its topic branch is
`feat/qualified-review-scorecards`; implementation and delivery evidence use separate commits. It
remains draft and unmerged. Reviewer attestations do not establish verified qualifications, account
controls or legal acceptance.

Draft PR #12 adds private normalized-text case ingestion and binding on
`feat/qualified-review-scorecards` at `897be38207bf375701c9004b3ca9dec23323af47`. Its topic branch
is `feat/private-evaluation-cases`; implementation and delivery evidence use separate commits. It
remains draft and unmerged. No actual case acquisition, extraction verification, provider send or
legal acceptance is included.

Draft PR #13 adds retained DOCX originals and mechanical extraction reproduction on
`feat/private-evaluation-cases` at `cb7e7922eb7147fdf22edacdbb999de42d7408b1`. Its topic branch is
`feat/private-docx-ingestion`; implementation and delivery evidence use separate commits. It remains
draft and unmerged. No actual case acquisition, human fidelity approval, provider send or legal
acceptance is included.

Draft PR #14 adds scoped human extraction fidelity tooling on `feat/private-docx-ingestion` at
`1547b2a905436a589932638d56962b07dfc37d1b`. Its topic branch is `feat/human-extraction-fidelity`;
implementation and delivery evidence use separate commits. It remains draft and unmerged. No actual
reviewer participation, source admission, provider send or legal acceptance is included.

Draft PR #15 adds authorized browser extraction fidelity review on `feat/human-extraction-fidelity`
at `6a554bc4813dc84348dcfff16948a3d8d807ad25`. Its topic branch is `feat/web-extraction-fidelity`;
implementation and delivery evidence use separate commits. It remains draft and unmerged. The
auxiliary approximate preview does not adopt an editing engine or establish Word/legal acceptance.

Keep the planning change separate from implementation. Review/merge the baseline and browser PRs in
dependency order when authorized. Until then, any dependent draft PR must name its exact base; after
the base merges, retarget and inspect the complete diff and checks. Never mix infrastructure or
experimental editor adoption into a model-review PR.

Use the [contribution workflow](../../CONTRIBUTING.md) for coherent checkpoints, topic branches,
independent final-diff review and draft PRs. Local commits use the maintainer's verified GitHub
identity and no-reply address. Never auto-merge or force-push. Public publication follows the
separate [release gate](../roadmap.md#public-release-gate).

The [earlier review architecture notes](review-foundations.md) remain design history. Their broad
snapshot/artifact proposals are not implemented records; the current milestone supersedes their
numbered delivery sequence. Preserve the documented manual annotation authority and all current
source restrictions as new processing capabilities arrive.

## Durable private unapproved-candidate preparation

The follow-up above #31 adds the first product consumer of the confined adapter. Exact immutable
request/source/profile manifests, atomic queue/outbox writes, fenced DB-clock leases, authorized
status/cancellation/inspection, private produced receipts and crash recovery are implemented by
[ADR 0041](../decisions/0041-durable-unapproved-candidate-preparation.md). Enforcement
implementation is shared from `services/document-candidates`; the API imports configuration only and
the separate opt-in worker runs the document engine. Migration 0010 remains an explicit operator
action.

At this historical backend checkpoint the browser had no preparation action. Later ADRs 0042–0043
connect preparation, progress, cancellation, validation inspection and comparison to saved
proposals; the newer checkpoints above record that implementation. Original documents and proposal
decisions remain unchanged; approval/download, tracked final delivery, broader Word acceptance and a
supported self-host union retain separate gates. See the
[candidate plan](durable-document-candidates.md) and [operator guidance](../candidate-worker.md).

Implementation `8195157bfd364ff63ac1e5bcf5a8675e67af1c44` and the separate
[delivery evidence](../durable-candidate-preparation-delivery.md) record local repository, real
PostgreSQL/HTTP, 120 browser and measured confinement/real-adapter acceptance. Remote checks are
owned by the current topic PR; no draft is merged by this checkpoint.

Draft #32 contains this durable checkpoint, stacked on #31. Current-head CI remains the remote
acceptance authority.
