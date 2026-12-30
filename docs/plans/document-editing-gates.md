# Review and document-editing gates

Status: historical experimental plan with the first-gate delivery update below. No engine adoption
or candidate-producing application implementation is accepted. Based on the
[26 October measurements](../research/document-engines.md),
[ADR 0004](../decisions/0004-document-evidence-identity.md) and
[proposed ADR 0007](../decisions/0007-document-engine-adoption.md).

Sequencing update: manual review and browser CI are implemented. The
[configured-review milestone](assisted-review.md) and source-bound replacement proposals have also
been implemented in the product topic stack. The review/proposal PR wording below is historical
design context; real legal-quality acceptance and product editing remain separate gates.

Delivery update, 28 October 2026: manual source-bound proposals are implemented in draft #21. The
[structural first-gate proof](../../experiments/document-engines/structural-proof/README.md) now
reproduces independent exact-node validation and the pinned engine's missing source-path to
live-session-handle bridge. Four owned controls produce 15 source anchors and zero resolved engine
bindings. This is a recorded **no-go**, with no mutation/save/candidate or 50-input matrix
attempted. See [ADR 0029](../decisions/0029-structural-docx-proof.md) and the
[pinned-source research](../research/docx-structural-targeting-2026-10.md). The historical
measurement and planned gates below retain their original meanings. A narrow upstream live-session
read API must be proved before candidate-producing integration; no engine is adopted.

Separate modified-source follow-up, 28 October 2026: the
[live-session experiment](../../experiments/document-engines/live-session-proof/README.md) now
compiles the owning-session API through C#/WASM/TypeScript and verifies 14 main-story source
bindings across the four controls. The one header anchor remains out of profile. Two exact second
repeated locations are mutated only in memory; no candidate is saved. The published-runtime no-go
above is unchanged. [ADR 0031](../decisions/0031-live-session-structural-mapping.md) and its
[delivery evidence](../docx-live-session-proof-delivery.md) define the narrow success and remaining
gates. Saved/reopened package preservation and tracking/revision receipts now precede any
candidate-producing product adapter; engine adoption remains blocked.

Saved-byte follow-up, 28 October 2026: the
[saved literal experiment](../../experiments/document-engines/saved-candidate-proof/README.md)
measures four whole-package save-only controls and seven literal edits. All raw saves retain a
declaration-metadata refusal. An explicit bounded adapter corrects only that observed label change.
V1's exact target-attribute policy remains blocked at 8/11 because three cases gain
`xml:space="preserve"` on touched leaves; no run split or bold loss is observed. A separately
versioned expected touched-leaf whitespace policy passes 11/11, retaining exact formatting/topology
and all outside-target checks. Every final package receives a fresh independently verified
projection and new-session bindings. See
[ADR 0033](../decisions/0033-saved-literal-candidate-proof.md). Tracking-setting preservation,
revision-carrier receipts and inherited-history protection are next, before durable candidates,
approval/download, broader corpus and Word/browser gates.

The following first-gate requirements are historical; the updates above record their measured
outcomes. Before expanding the experiment, prove an exact OOXML part/path-to-private-engine-handle
bridge with repeated identical paragraphs. The pinned public declarations have not established that
lookup. Also add a versioned exact-target/package-delta validator alongside the retained legacy
checker: its `untouched_tree` removes all paragraphs matching the target phrase, so repeated-target
collateral edits could escape comparison; relationship and part checks are subsets, not complete OPC
equality. Preserve old reports for comparison and keep independent validation strict.
Revision-change receipts in the pinned declarations are a candidate to test, not demonstrated
replacement for the current author-name filter. These are the first go/no-go gates before
tracking/history and the 50-input matrix.

## Recommendation and build order

Proceed with persisted review findings and replacement proposals now. Run one isolated Docxodus
adapter experiment alongside that work. Keep editor adoption blocked until that experiment and the
Word gates pass. A reviewed proposal is useful work product even before the platform can apply it;
it must not be labeled a changed document, an approved artifact or an exported redline.

1. **Next product PR: review work product.** Store a finding, rationale, exact source evidence and a
   proposed replacement against immutable input versions. Let a lawyer inspect the original and
   replacement side by side, record a review decision and resume after restart. Start with authored
   proposals and real persisted operations; add one configured model adapter behind the same
   contracts. A deterministic provider belongs in tests and must not become a product “AI review.”
2. **Parallel experimental PR: version-bound edits without embedded engine IDs.** Prove the small
   adapter below in the excluded experiment, preserving all existing reports and checks. Resolve
   tracking-setting behavior and demonstrate exact next-version mappings. This PR does not install
   Docxodus into the product workspace or ship an editor UI.
3. **Candidate/artifact PR only after the technical gate.** Persist an unapproved DOCX candidate,
   validation report and edit manifest with fenced commit, idempotency and source lineage. Approval
   binds the exact candidate hash and action; it cannot approve an unspecified future export.
4. **Word gate, then bounded browser integration.** Verify the saved bytes in the three Word
   surfaces, the real browser CSP and independently hosted assets. Only then make the appropriate
   capability available to users and revisit ADR 0007. Complete native editing and collaboration
   remain platform milestones; these steps do not replace that destination.

## What the present measurements establish

The 40 owned inputs produced 200 operations in each configuration. With persistent engine IDs, all
160 mutated exports raised OpenXML undeclared-attribute findings. With persistence disabled, all 200
exports passed the tested OpenXML/closure checks, while the changed paragraph's engine ID failed to
survive reopening in every mutation. Both configurations changed `word/settings.xml` in the 120
tracked/accept-new/reject-new cases; only no-op/direct cases met strict outside-target XML parity.
No candidate is adopted and no Microsoft Word result exists.

Three limitations must shape the next experiment:

- The mutation target is the same plain paragraph even when another part of the input contains a
  table, header or revision. Preservation of those features does not establish safe editing inside
  them. Eight inputs contain inherited review history; the other 32 cannot demonstrate its
  retention.
- The anchor check tests membership of the previous ID in a new index. A stronger check must verify
  the exact part, node, full text and digest; a surviving ID could otherwise refer to the wrong
  target.
- New revisions were selected using a synthetic author's display name, which is unambiguous in the
  current inputs. Real files can contain an inherited revision with the same name. A batch must be
  identified by transaction receipts and exact revision IDs/hashes, never author-name equality
  alone.

The input fixtures passed the candidate-supplied OpenXML SDK Office 2019 check and the independent
package inspector. That is useful regression evidence, not a complete ECMA-376 or Word certificate.

## Three identities, with different promises

| Identity             | Binding and behavior                                                                                                                                                                                                           |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Historical evidence  | Existing `SourceSpan`: exact document/extraction IDs and hashes, UTF-8 range and quote/hash. Immutable forever; resolves only that historical extraction.                                                                      |
| Platform edit anchor | A platform UUID bound to one editable binary version/hash, one projection contract/version and one exact block/range. Valid only for that version. A successful edit creates a new anchor record and an explicit lineage link. |
| Engine handle        | An adapter-private session ID and local session revision. May change at save/reopen. Never a public evidence ID, durable business key or client-supplied authority.                                                            |

The proposed route uses `persistAnchorIds: false` and a **sidecar** stored with the exact immutable
binary version. It does not need to write internal `Unid` attributes into DOCX. The sidecar's
locator is structural and version-scoped: package part URI, supported node kind and a
namespace-aware element path with sibling indices. A path is meaningful only under the exact input
binary hash; it is not claimed to survive an external Word edit, a reordered paragraph or another
version.

Bind a locator to an engine handle only after inspecting that exact package and checking the full
block text and fingerprint. A global literal search may help a user discover a target, but must not
resolve an ambiguous edit. Repeated identical paragraphs in different parts or cells must retain
distinct locators. A SourceSpan's extraction offsets cannot be substituted for these coordinates.
Plain-text proposals remain unbound until this exact structural mapping succeeds.

After a platform edit, create a new immutable binary version and explicit before/after anchor
records. The before record continues resolving against the old bytes; it is not moved. Reopen and
verify the after locator, exact text and fingerprint before publishing the candidate. If a unique
mapping cannot be proved, return an unresolved candidate and do not commit an applicable edit. An
externally edited/imported file is a new version requiring fresh binding and review, even if its
filename or visible text happens to match.

This is an explicit identity design, not a claim that the old engine IDs have become stable. Keep
the current 0/160 engine-ID result and validation failure reports intact. A decision to use sidecar
anchors must be reviewed as a clarification to ADR 0007's anchor requirement, with new platform
invariants demonstrated; it must not silently turn a failed test into a passing score.

## Smallest proposed adapter

Keep this experimental interface application-owned and narrow. These names are a plan, not newly
published wire contracts or a universal document model:

```ts
interface DocumentEditPort {
  inspect(input: ImmutableBinary, config: ProjectionConfig): Promise<EditableProjection>;
  prepare(input: PrepareReplacement): Promise<PreparedCandidate>;
  decide(input: DecideNewRevisionBatch): Promise<PreparedCandidate>;
}
```

`EditableProjection` returns supported structural block locators, full text and fingerprints, plus
the engine/configuration descriptor. Engine handles stay private. `prepare` takes:

- Base document/artifact version UUID, binary SHA-256 and expected artifact-head revision.
- Platform anchor UUID, projection version/configuration hash and exact structural locator.
- Full expected block text and its UTF-8 SHA-256, the exact substring and range being replaced, and
  literal replacement text. Range units are explicitly UTF-8 bytes **within the anchor text**, not
  extraction offsets; the adapter verifies code-point boundaries before translating to engine units.
  Disable smart-quote substitution and Unicode normalization.
- An operation UUID/idempotency key, canonical argument digest, authenticated revision-author
  identity and the explicit `preserve-input-tracking-setting` save policy.

First compare the platform expectations with the exact input. Then obtain current engine text/hash
and pass `expectedText`, `expectedContentHash`, exact match count and the actual current session
`expectedVersion` immediately before each mutation. A fresh session's local revision is not the
database artifact revision; comparing those integers would not establish concurrency safety. A match
count of one within the chosen block is required for the initial replacement operation. Unsupported
scopes, ambiguous ranges, stale versions and mismatched hashes fail before mutation.

`PreparedCandidate` contains candidate bytes/hash, input/argument hashes, before/after anchor
bindings, exact added-revision IDs and record hashes, engine/configuration versions and the full
validation result. It cannot publish, overwrite an original, grant access or approve itself.
`decide` accepts only that candidate's version/hash and receipted new revision batch. It preserves
all inherited records, including those sharing the new reviewer's display name.

The authorized application later computes outside a database transaction, then rechecks subject
authority for every contributing source, current input/head revision, approval where applicable, and
worker fence at commit. Candidate version, sidecar, receipt and outbox commit atomically. The same
operation ID plus the same arguments returns the same committed receipt; different arguments
conflict. A candidate hash or review author cannot substitute for current authorization.

## Bounded experimental PR

Suggested title: **Prove version-bound DOCX replacement and preserve input tracking settings**.

Scope is the existing excluded `experiments/document-engines` runtime, fixtures, an experimental
adapter and result documentation. Use the pinned MIT Docxodus 14.2.0 artifact and existing standard
library ZIP/XML tooling. No default dependency changes, proprietary/copyleft engine, cloud call,
browser editor, corpus or collaborative protocol is needed. Recheck notices for anything added.

### Export and tracking-setting hypothesis

Use persistence disabled. Do not repair undeclared attributes by suppressing validator findings,
loosening schema validation, dropping arbitrary unknown markup or adding a blanket ignore rule. If
embedded engine IDs are later required, that is a separately proved, standards-compliant extension
experiment; the current spike gives no such evidence.

Capture the input `w:trackRevisions` subtree, including absence and explicit on/off values. Keep the
API's decision to record this operation as tracked changes separate from Word's setting for future
edits. The intended default is to preserve the input setting while adding the requested tracked
change records. A change to that setting would require an explicit separate instruction.

The installed session declarations describe `setTrackedChanges` as a mode for **subsequent
mutations**, not a document mutation; do not assume switching it before save restores settings.
First investigate a narrowly scoped upstream MIT fix or an export option. If an original adapter
transform is necessary, prove that the settings diff consists solely of this observed subtree
change, restore its exact input state, and fail closed on any unexpected settings delta. Preserve
every other package part and revision record. Do not replace an arbitrary settings file wholesale or
use a regular-expression XML rewrite. Protected/locked tracking is unsupported until tested; reject
it explicitly rather than removing protection.

The unchanged independent checker must then report strict outside-target XML parity, and the
unchanged OpenXML/closure check must remain clean. A passing report must come from corrected bytes,
not a newly excluded field. Retain both raw-engine and final adapter results so the transform is
auditable.

### Fixtures and behavioral checks

Keep the existing 40 inputs byte-identical. Add at most ten original inputs to reach 50, with
provenance and SHA-256 manifests: target a table cell, header, footnote, split formatting runs,
emoji/decomposed-accent text, inherited revisions sharing the new author's name, explicit tracking
on, explicit tracking off, repeated identical paragraphs, and protected tracking. The latter two
include intentional refusal cases; do not count a correct refusal as a successful export. Missing
engine support remains a failed capability gate, not permission to delete the fixture.

For the original 40, retain all five operations and require 200/200 semantic/structural/review
checks, 200/200 strict outside-target XML checks and 200/200 clean final OpenXML/closure reports.
For the eight new positive inputs, attempt the same five operations and report each unsupported or
failed mode separately. Preserve actual denominators and inherited-history counts.

Add targeted negative assertions using those inputs:

- Two replacements from the same base: exactly one head commit, with the other rejected as stale. No
  automatic replay against a later version, including a same-text/ABA history change.
- Wrong binary/version/projection hash, changed expected block text, wrong substring, duplicate
  candidates, missing part, malformed/mid-code-point offsets and unsupported tracked-content range:
  no published candidate and no input mutation.
- Reopen the output and assert the new platform locator resolves to the exact expected part, node,
  full text and fingerprint. Assert the old anchor still resolves the old bytes; never assert that a
  native engine ID must survive. Verify unchanged neighbors and each inherited review record.
- Accept/reject only the receipted new batch. Seed an inherited same-name author and revision IDs
  that would expose a collision; an author filter or recycled ID must not consume inherited history.
- Every original tracking-setting state survives each supported operation. Unexpected changes in
  settings, fields, numbering, relationships or other parts fail the final result.
- Prepare/reopen produces no external reads and respects existing size/time/resource limits. Later
  integration tests must add fenced crash recovery, idempotent publication and revocation after
  preparation/approval; the in-memory experimental adapter cannot claim those properties.

Exit is an evidence-backed go/no-go for a **candidate-producing adapter**, not general editor
adoption. Stop and report if any required positive case needs a broad OOXML rewrite, undeclared
extension, ambiguous remapping or waived preservation check. Do not expand the spike into building a
replacement document engine.

## Manual and browser gates

Keep Word Windows, Word Mac and Word web explicitly pending until actual access is available. Record
Word version/build, operating system/browser, installed fonts, engine/configuration/input hashes and
exported hashes. The first manual pack should include the combined input, inherited
multiple-reviewer history, fields/numbering, header/footnote, table and Unicode mutation cases.

For each supported surface, open the original and candidate, check for repair prompts, inspect
inherited and newly added revisions/comments, accept and reject only the new changes, save, reopen
and reimport as a new immutable version. Compare text, page/visual layout, fields, numbering,
headers/notes, relationships, history and source lineage. Never claim the sidecar survived an
external edit; prove that historical anchors remain valid and changed imports require rebinding.
Then cover the complete supported fixture inventory before a broad fidelity claim. A valid XML
package, a LibreOffice conversion and a screenshot are not substitutes for these Word checks.

The browser experiment separately proves strict-CSP initialization, locally served WASM/assets, no
mandatory hosted account, realistic long-document memory/startup, accessibility and useful
failure/recovery. Distributed browser/server engine versions must agree. Real-time simultaneous
editing needs its own conflict model and evidence; serialize mutations initially.

## Review work that can ship before those gates

The immediate product acceptance flow is: upload an owned source and amendment, save or generate a
review finding, inspect its exact cited passage, author a replacement proposal, record a review
decision, restart the API/worker and recover that same unapproved work product. A revoked colleague
must lose the finding title, rationale, replacement and evidence as well as the original bytes.

Use a versioned supplied playbook with an explicit jurisdiction profile. Persist model/prompt/
playbook versions and the full input set for real model-generated findings. Resolve every cited
quote mechanically; a matching quote establishes location, not legal support. Show unsupported
claims and missing evidence explicitly and assess usefulness with a lawyer on the owned fixtures. No
UK/Ireland competence claim follows from this slice.

An unbound replacement proposal references evidence and its expected exact text but has no active
OOXML edit command. Record draft/review decisions with revision checks and source restrictions.
Model generation, human review, application approval and artifact approval are different events. Do
not place a working Apply, Export redline or artifact-approval control in the UI until its real
backend capability is released. This lets the review workspace progress while the document engine
has an honest, independently reviewable gate.
