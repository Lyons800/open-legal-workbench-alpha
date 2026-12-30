# ADR 0040: Confined literal saves with independent final-byte validation

Status: implemented bounded experiment; the complete local measured proof passes. No product
candidate persistence, approval or download is introduced.

## Context

[ADR 0039](0039-confined-docx-runtime-proof.md) confines actual read-only Node/WASM projections.
[ADR 0033](0033-saved-literal-candidate-proof.md) separately demonstrates a bounded saved-output
profile outside that confinement. Neither proof establishes a confined mutation-to-final-byte
validation path. Engine measurements, successful serialization and reopened text cannot establish
whole-package preservation.

WordprocessingML separates stories and carries formatting in runs; OPC relationships and binary
parts also survive beyond the edited text. The existing independent expected-tree validator is a
better authority than the engine's own observations. Keep its exact-attribute V1 no-go and
explicitly versioned touched-leaf whitespace V2 policy unchanged.

## Decision

Keep the composition in excluded `experiments/document-engines/confined-candidate-proof`. Reuse the
unchanged compiled engine, original controls, literal helper, declaration-label transform and Python
OPC/expected-tree validators. The required matrix remains four complete-package save-only cases and
seven untracked literal edits. It includes a second identical paragraph, a table cell, repeated
stories, cross-run punctuation, deletion and supplementary Unicode. Tracked changes remain outside
this operation; their separate proof is not inherited containment evidence.

### Fixed operations and immutable requests

Copy original bytes and all request metadata synchronously before asynchronous work, including
projection, edit and bundle identities. Node accepts only `save-only` or `literal-edit` canonical
UTF-8 frames with exact keys. Bind original binary/version, complete projection, selected node/text
fingerprints, half-open UTF-8 range, selected literal, replacement and runtime manifest. Refuse
ambiguous literals, split scalars, stale identities, unknown fields, BOM/trailing/duplicate frames
and unsupported replacement controls. A separate canonical projection payload hash binds the full
inventory: the existing `projectionSha256` retains its compatibility meaning as the **profile**
hash. Neither is an authorization decision.

The existing Node OS profile and all resource limits stay unchanged. A distinct schema-2 manifest
with fixed `literal-candidate-v1` capability adds exactly five verified read-only assets, for 246
entries. Default schema-1 read-only manifests retain 241 entries. Program/manifest mismatches refuse
before job creation. There are no caller-selected executables, mounts, environments or resource
limits. Saved bytes travel over bounded stdout; the filesystem remains read-only. Raw and final
packages are each limited to 512 KiB so base64 plus closed metadata fits the unchanged 1 MiB Node
output limit. This deliberately supports less than the original input limit.

### Three independent process lifecycles

1. **Confined Node mutation/save.** Validate request/source guards before importing the compiled
   engine, perform one guarded literal replacement or no-op save, and close sessions. Return exact
   raw bytes, byte hash/length and closed engine observations. The response explicitly states
   `unvalidated-raw`; it cannot claim independent validation or artifact approval.
2. **Confined Python derivation and validation.** A separate `linux-docx-python-candidate-v1`
   profile mounts only the fixed interpreter/stdlib/native dependencies and owned validation
   scripts. Namespaces, capabilities, seccomp and all-descriptor closure isolate it from application
   trees, host temporary files, credentials and network. Process/thread/socket creation is denied.
   CPU is 3 seconds, address space 256 MiB, wall time 5 seconds, descriptors 32, core/file-size
   zero. These are a distinct single-process profile, not Node's cgroup budget. Operator-controlled
   host runtime files remain trusted; this is not a supported installation recipe or
   host-administrator defense. It independently regenerates the **complete** original projection,
   retains raw strict validation, applies only the existing verified declaration-label transform,
   runs the unchanged V2 final-byte validator and produces fresh locators/fingerprints from those
   exact final bytes. V1 diagnostics remain visible. Unknown
   structural/package/formatting/protection deltas refuse, never repair.
3. **Fresh confined Node final-byte reopen.** Reopen the exact final bytes in a new read-only
   confinement and bind all supported paths to the independently generated final projection. A raw
   same-session reopen cannot replace this gate. Original anchors and private session handles are
   never reused as after-version authority.

Each hop must finish its entire lifecycle before its output is accepted. Node requires its
kill/reap/empty/stopped-scope observations. Python requires its trusted entry marker and completed,
reaped process with no timeout/overflow; no child process/thread creation is permitted. A valid
early response followed by a hang fails. Diagnostics never expose raw parser/runtime errors or
document text.

### Final-byte evidence

The owner rehashes every received binary and verifies request, source, raw, transform, final and
projection links. Ordered receipts distinguish raw validation, declaration derivation, independent
final-byte validation and final-byte projection. The final validator constructs the expected target
from immutable source leaves, range and replacement, compares the entire package, and preserves all
outside-target content and formatting. It does not trust a candidate-supplied expected tree.

Keep raw strict refusals and V1's 8/11 result; require V2's full 11/11 and eleven fresh confined
final-byte reopens. No successful transform, engine checkpoint or hash alone is a fidelity receipt.
Retained evidence uses sanitized hashes and observations; no DOCX bytes, source text or executable
session handles enter Git. Source inventories are local integrity evidence, not signed attestations.

## Alternatives and consequences

- Running Python in the owner or parsing ZIP/XML in Node collapses the independent confinement
  boundary. Only trusted synthetic fixture generation may run outside the data-processing profile.
- Granting a writable directory to save is unnecessary for the in-memory serializer and widens
  filesystem authority. Bounded framed bytes suffice for this profile.
- Relaxing the validator or masking a paragraph hides collateral changes. Keep the existing exact
  expected trees and declaration transform as distinct, inspectable steps.
- Extending the Python parser's thread/memory policy to fit WASM changes another reviewed boundary.
  Keep the profiles separate and prove each one under its actual runtime.
- Adding product commands now skips durable lineage, authorization and recovery. This proof supplies
  the technical adapter prerequisite, not a committed work-product workflow.

## Verification and next gate

Run closed-framing/source/Unicode/lineage controls, actual Python namespace/capability/timeout
controls, unchanged Node hostile controls and all eleven real compiled save/validation/reopen cases.
Reproduce fixture hashes and preserve all five historical reports. Source and staged assets must
remain exact throughout each proof; no retries or widened resource budgets can manufacture a pass.
Run `pnpm check`; CI rebuilds the pinned engine and runs the new gate after the existing proofs.

Next, implement durable unapproved-candidate preparation with immutable manifests, fenced attempts,
idempotency, current authority at execution/commit, cancellation and crash recovery. Follow
[the candidate plan](../plans/durable-document-candidates.md). Product uploads, artifact approval,
download, tracked final-byte receipt authority, broader document/Word acceptance, distribution
rights and supported installation remain separate gates.

Primary references:
[Microsoft document structure](https://learn.microsoft.com/en-us/office/open-xml/word/structure-of-a-wordprocessingml-document),
[whitespace semantics](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.texttype.space?view=openxml-3.0.1),
[ECMA-376 packaging and markup](https://ecma-international.org/publications-and-standards/standards/ecma-376/)
[Linux cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html),
[Python resource limits](https://docs.python.org/3.13/library/resource.html) and
[Python XML security](https://docs.python.org/3.13/library/xml.html#xml-security). The composition
and acceptance gates are our architectural inference from those mechanisms and the measured
controls, not vendor certification of preservation, legal quality or security.
