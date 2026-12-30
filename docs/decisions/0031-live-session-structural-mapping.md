# ADR 0031: Experimental same-session structural paragraph mapping

Status: accepted bounded experiment; document application and engine adoption remain gated. Date: 28
October 2026.

## Context

[ADR 0029](0029-structural-docx-proof.md) recorded that the published Docxodus runtime could not
prove an exact source-path-to-live-handle correspondence. Identical paragraphs cannot be
distinguished by searching their text or pairing independent enumerations by order. An optional
TypeScript field does not establish that a compiled WASM bridge supplies it.

The immutable original binary, independent extraction evidence and engine session have different
identities. A missing structural bridge must not be worked around by reconstructing the engine's
private identifier algorithm or persisting its bookkeeping attributes into the original.

## Decision

Maintain a small MIT source patch against the exact upstream commit inside the excluded
[`live-session-proof`](../../experiments/document-engines/live-session-proof/README.md) experiment.
Add a read-only owning-session API through C#, manually serialized JSON, WASM export and the
matching TypeScript wrapper. Its mandatory expected session version is a nonnegative safe integer.
The API uses only an already prepared current index and resolves each private handle to its actual
live XML element before deriving its package part and expanded-QName path with one-based same-name
sibling indices. It never prepares an index, saves, changes XML or consumes history as part of this
read.

The versioned first profile is `main-plain-paragraph-v1`: ordinary main-body paragraphs and one
ordinary table-cell level, with a small explicit leaf-formatting vocabulary. Unsupported stories,
ancestry or content produce explicit refusals. Ambiguous, duplicate, unresolved or incomplete
eligible mappings and bounded-output violations fail the entire read. Current index preparation is
an explicit caller operation; stale/unprepared/disposed sessions cannot silently reuse an old map.
The session remains single-threaded.

The platform proof first independently resolves the original package's exact locators and
fingerprints. It verifies the exact binary SHA-256, complete eligible path coverage, distinct
handles, full text and UTF-8 hashes against the live snapshot. Bindings carry original version/hash,
projection hash, node fingerprint and session revision. Private handles remain local to the owning
session; retained evidence contains source identities and paths, not executable handles. A source
header outside this profile and an opaque engine refusal are separate observations, not a fabricated
header-to-handle binding.

Compile the pinned C#/WASM and TypeScript together using the retained local SDK/workload and
dependency locks. Keep acquisition, workload installation and build explicit; default verification
does not download or compile. Guard original source bytes, reviewed patch inputs and added build
inputs. Hash the complete compiled runtime tree before importing its entry point, including WASM,
boot assets and declarations. The receipt records a local build, not a signed release, hermetic
execution or a cross-machine reproducibility claim. No third-party source/toolchain/binary becomes a
default product dependency or a Git-vendored runtime.

## Alternatives

- Search repeated text or zip lists by ordinal: fails exact location and ambiguity requirements.
- Reconstruct private hashes: turns an implementation detail into platform targeting authority.
- Patch only the static structure DTO or declarations: does not prove same-live-session provenance.
- Adopt a full editor now: exceeds the measured capability and leaves preservation gates open.
- Treat compilation as fidelity proof: does not establish package preservation or Word behavior.

## Consequences and verification

Native tests compare live XML, complete package checkpoints, session revision and undo/redo state.
Actual compiled-runtime tests compare paths against the independent OPC projection, distinguish
repeated siblings/cells, retain Unicode hashes and exercise stale, invalid and unprepared reads. Two
guarded in-memory untracked mutations test that only the explicitly selected second location
changes; no candidate is saved or persisted. Forged snapshots and stale/tampered compiled assets
must refuse before they can become bindings. Preserve the historical published-runtime no-go and all
forty legacy input hashes unchanged.

This does not add an Apply/Export action, artifact table, worker, public contract or editing UI.
Tracking-setting preservation, exact added-revision receipts, saved/reopened candidate validation,
inside-target formatting, the broader fixture matrix, uploaded-file confinement, browser CSP,
bundled distribution rights and Word Windows/Mac/web remain separate gates under
[ADR 0007](0007-document-engine-adoption.md). Passing this structural profile does not accept the
engine for product use.
