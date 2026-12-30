# Document-engine comparison — 26 October 2026

Keep ADR 0007 proposed. **Docxodus merits the next bounded browser/Word interoperability experiment;
it has not passed adoption gates.** Its persistent-anchor option and export validation currently
conflict. Current SuperDoc has a separately proprietary engine, so the earlier AGPL/commercial
summary is incomplete. No candidate enters the default application dependency graph.

## Versions and rights

Primary registry metadata and artifact integrity are recorded in
[`results/versions.json`](../../experiments/document-engines/results/versions.json). Repo snapshots
are distinct from npm artifacts; a current HEAD is not asserted to be a release's source commit.

| Candidate           | Pinned observation                                                                                   | Rights and execution                                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Docxodus            | npm `14.2.0`; source `ceb5cde9dfc767a6ecc4726e06456f15b1249213`; .NET WASM `10.0.14`                 | MIT package; executed locally through Node 24.21.0. Complete bundled runtime/dependency notices still require audit.        |
| SuperDoc            | npm `superdoc@2.26.0`, dependency `@superdoc/docx-engine@0.25.0`; current SDK `@superdoc/sdk@2.23.0` | AGPL wrapper plus separately proprietary engine; metadata/license inspection only, no engine execution or benchmark.        |
| OpenContracts       | repository snapshot `dd471b03fd5e70abf433a446fff6fcc334ff7c3c`                                       | MIT corpus/annotation substrate, not demonstrated as an equivalent native DOCX edit/export engine; not installed or scored. |
| LibreOffice control | bundled `LibreOfficeDev 26.8.0.0.alpha0`, build `2c87e51eeaa2b413ff4ae097b2705eea1995d8e5`           | MPL 2.0 and component-specific licensing; no-edit conversion control only, not an embedded browser candidate.               |

[Docxodus source and MIT license](https://github.com/JSv4/Docxodus/tree/ceb5cde9dfc767a6ecc4726e06456f15b1249213)
and [its exact npm artifact](https://registry.npmjs.org/docxodus/14.2.0) identify the tested
release. It was published on the day of this experiment; these findings do not establish release
maturity.

The [SuperDoc engine license](https://docs.superdoc.dev/resources/docx-engine-license/) restricts
benchmarking/validation and competitive or substitute implementations, among other uses. Those
published terms prevent this comparison from proceeding within the intended unrestricted experiment.
The [2.26.0 registry manifest](https://registry.npmjs.org/superdoc/2.26.0) explicitly depends on the
engine; its [0.25.0 metadata](https://registry.npmjs.org/@superdoc%2fdocx-engine/0.25.0) points to a
separate license. The packages were removed from this isolated runtime before importing or executing
the engine. No AGPL or proprietary implementation was copied into core. A separately permissible
agreement and redistribution review would be required to revisit this candidate; an AGPL wrapper
alone does not meet the Apache-compatible default goal.

[OpenContracts](https://github.com/Open-Source-Legal/OpenContracts/tree/dd471b03fd5e70abf433a446fff6fcc334ff7c3c)
remains worth evaluating at the corpus/annotation boundary rather than assigning it a fictional
editor score. [LibreOffice's licensing](https://www.libreoffice.org/licenses/) also requires its own
distribution review. No models or cloud services ran; no fonts were downloaded or embedded. The
synthetic fixtures reference a font name only. Actual fallback and font-file rights remain separate
from code licensing.

## Reproducible measurements

The [isolated harness](../../experiments/document-engines/README.md) generates **40 owned synthetic
DOCX inputs**, including tables/merges/nesting, numbering, headers/footers, notes, fields,
bookmarks, content controls, links, Unicode, an owned image and inherited comments/revisions. Eight
fixtures contain inherited review state. Most are small; one has 100 additional paragraphs. This is
feature coverage, not a representative legal-document population.

Each engine run performs five operations per input: no-op export, direct replacement, tracked
replacement, accept only the new author's batch, and reject only that batch. The target changes “30
days” to “60 days”; stale version requests must fail without another mutation. The exported file is
reopened. These are **200 operations on 40 documents**, not 200 independent documents.

| Docxodus observation                                 | Persisted anchors enabled for mutations | Persisted anchors disabled         |
| ---------------------------------------------------- | --------------------------------------- | ---------------------------------- |
| Open/edit/decision/export/reopen and expected target | 200/200                                 | 200/200                            |
| Independent selected preservation checks             | 200/200                                 | 200/200                            |
| Stale mutation rejected without version advance      | 160/160                                 | 160/160                            |
| Inherited review identities retained                 | 8/8 relevant fixtures in each mode      | 8/8 relevant fixtures in each mode |
| Unchanged paragraph anchor survives reopen           | 200/200                                 | 200/200                            |
| Changed paragraph anchor survives reopen             | 160/160 mutations                       | 0/160 mutations                    |
| Exports without OpenXML/closure findings             | 40/200 (no-op only)                     | 200/200                            |
| Strict outside-target XML parity                     | 80/200                                  | 80/200                             |

The independent inspector verifies expected text across actual document stories, structural counts
and values, field instructions, inherited IDs/authors/text, package relationship closure and
canonical XML outside the target paragraph. Its selected checks all pass; that does not override the
stricter failures. Candidate-supplied OpenXML SDK validation separately reports
`Sch_UndeclaredAttribute` on persisted `{http://powertools.codeplex.com/2011}Unid` attributes: **all
160 mutated outputs fail that check**. Disabling persistence removes those findings but
changed-paragraph anchors no longer survive reopen, including the reject-new case. This is an
observed version/anchor design tradeoff, not permission to suppress validation or retarget
historical citations.

Follow-up code inspection found a scope limitation in the legacy independent checker:
[`untouched_tree`](../../experiments/document-engines/inspect_packages.py) removes every paragraph
containing the target phrase, rather than one exact part/node locator. Relationship and original
part checks also test subset preservation, not full package equality. The original fixture
measurements remain unchanged; this checker cannot certify repeated-target collateral-edit safety or
complete OPC equality. The [next proof](../plans/document-editing-gates.md) retains the old
checker/results and adds a versioned exact-target/package-delta validator before stronger claims.

In both configurations, all tracked/accept-new/reject-new cases add `w:trackRevisions` to
`word/settings.xml`. Thus only no-op/direct cases meet strict outside-edit XML parity. Accepting or
rejecting a new batch does not restore that setting. A documented save policy and Word testing must
decide whether this delta is acceptable; the current harness does not waive it. No inherited review
records were lost under the defined identity checks.

The local Node/WASM initialization measured about 247 ms; warm operation medians ranged about 14–19
ms in the persisted-anchor run, including reopen. The package's published unpacked size is
45,654,846 bytes. These tiny-fixture, single-host observations establish neither browser startup nor
large-document performance. Nonfatal WASM jiterpreter warnings appeared on stderr.

The bundled development LibreOffice build exported 40/40 no-op controls. Exact story-text parity
held for 36/40, field-instruction parity for 37/40, and original review identity signatures for 0/8
review-bearing inputs. Header/footer/tab/combined story mismatches and rewritten IDs warrant
inspection; these strict comparisons do not establish visual damage or deletion of comment text. It
normalizes XML extensively and is not a drop-in target-edit benchmark.

## Decision gates

1. Keep original binary versions and platform evidence immutable. Engine anchors need a separate
   version-bound mapping; neither content-derived IDs nor unvalidated custom attributes may silently
   become the platform's historical evidence identity.
2. Resolve persistent-anchor export validation and tracked-setting behavior, then rerun the same
   fixtures. Retain expected-delta policies explicitly; do not weaken the independent checker.
3. Test browser loading with the actual strict CSP and offline self-hosted assets, bounded hostile
   input processing, serialized version conflicts, and realistic long legal documents. Audit the
   complete WASM/runtime/font supply chain and deterministic release inputs.
4. Open, edit, save and reopen in **Word Windows, Mac and web**. Inspect all reviewer histories,
   fields, numbering, headers/notes, repair prompts and anchors, and perform page/visual
   comparisons. All these manual gates remain pending; no “Word compatible” or “lossless” claim is
   supported.
5. Only after these gates, choose one authoritative edit transaction owner behind an application
   port. No borrowed engine schema, model or vendor SDK becomes the domain contract.
