# Exact DOCX targeting — 28 October 2026

The pinned Docxodus npm/WASM surface does not yet establish the structural binding required to apply
a source-bound proposal. Preserve the successful proposal workflow, but keep document application
blocked. A declaration of an optional anchor is not proof that the installed runtime returns it.
This investigation and the independent package checks are an offline experiment; they do not select
an editor or implement candidate persistence.

Follow-up: a separate
[modified-source experiment](../../experiments/document-engines/live-session-proof/README.md) now
compiles a narrow owning-session read API and verifies 14 main-story source bindings. It uses a
local pinned SDK/workload, rather than the published binary investigated below. Its
[delivery record](../docx-live-session-proof-delivery.md) and
[ADR 0031](../decisions/0031-live-session-structural-mapping.md) supersede the missing local
toolchain as the next obstacle; saved-candidate preservation and tracking gates remain open. The
original public-runtime observations and no-go snapshot below retain their historical meaning.

The new [structural proof](../../experiments/document-engines/structural-proof/README.md) covers
four original synthetic inputs: repeated siblings, repeated table-cell paragraphs, the same passage
in main/header parts, and Unicode. Its bounded record is
[`bridge-proof.json`](../../experiments/document-engines/structural-proof/results/bridge-proof.json).
Generated packages and full local diagnostics remain under ignored
`.artifacts/docx-structural-proof/`. The original 40 inputs are not regenerated or re-scored, and
this first-gate no-go does not count as completion of the proposed 50-input editing matrix.

## Version and rights boundary

The excluded runtime remains `docxodus@14.2.0`, pinned by its existing npm lockfile. An official
registry lookup on 28 October returned the same version as `latest`, with source git head
`ceb5cde9dfc767a6ecc4726e06456f15b1249213`. This is a dated metadata observation, not a promise that
future upstream releases behave the same. The package, pinned source and MIT notice are separate
evidence from an unpinned website or README. No dependency was added to the application workspace.
See the [exact release metadata](https://registry.npmjs.org/docxodus/14.2.0),
[current registry observation endpoint](https://registry.npmjs.org/docxodus/latest) and
[pinned MIT license](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/LICENSE).

MIT permits an independently reviewed source modification with the required notices retained. It
does not finish the distribution review for the bundled .NET/WASM runtime, Open XML SDK, other
component notices or fonts. An upstream contribution also needs its current contribution
requirements checked. The original structural-proof checkpoint included no upstream patch, pull
request, new SDK installation or modified engine artifact; the separate follow-up above now owns a
local patch and build. No public upstream contribution has been made. The
[earlier rights and measurements](document-engines.md) remain valid historical evidence, including
their failed preservation gates.

## What the public APIs actually expose

The installed `dist/types.d.ts` projection index provides `partUri`, private `unid`, kind, scope and
a truncated preview. `getAnchorInfo()` adds full reader-visible text and a live subtree content
hash. These are useful mutation guards once a target is resolved, but they do not give a
namespace-aware root-to-node element path. `raw.getXml(anchorId)` returns the selected subtree;
identical subtrees in the same part still have distinct locations. Finding text, taking the first
match or pairing two independent lists by ordinal does not prove the missing correspondence. The
[pinned npm session wrapper](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/npm/src/session.ts)
and
[session bridge](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/wasm/DocxodusWasm/DocxSessionBridge.cs)
are the relevant public surface, rather than the vendor's general fidelity claims.

The apparently promising static `getDocumentStructure(bytes)` has two narrower source facts:

- The C# analyzer seeds internal IDs from the document root and sets canonical anchors on table, row
  and cell structures. Its paragraph analyzer does not assign `AnchorId`.
- The WASM `GetDocumentStructure` transport maps the tree through `ConvertElement` and
  `ConvertElementShallow`; both omit `AnchorId`. Its table-column mapping omits the canonical table,
  column and cell anchor fields as well.

These omissions are visible in the pinned
[analyzer](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/DocumentStructure.cs#L205)
and
[WASM conversion](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/wasm/DocxodusWasm/DocumentConverter.cs#L676).
Consequently, the optional TypeScript `DocumentElement.anchorId` is insufficient evidence of an
available structural bridge. Even fixing that DTO alone would leave paragraph coverage and
same-live-session provenance unproved. Reconstructing the private deterministic ID algorithm in the
application would couple business targeting to an engine implementation detail and is not the chosen
remedy.

## Tracking settings and revision receipts

`setTrackedChanges()` changes only the recording mode for subsequent operations. The pinned
[implementation](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/DocxSession.cs#L385)
assigns a session field; it does not undo prior markup or restore document settings. In contrast,
creating revision envelopes calls
[`EnsureTrackRevisionsEnabled`](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/DocxSession.Text.cs#L1427),
which adds `w:trackRevisions` or removes an existing explicit value. Toggling the session mode
before saving therefore cannot establish the proposed preserve-input-setting policy. Microsoft's
[element documentation](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.trackrevisions?view=openxml-3.0.1)
also distinguishes the setting governing revision recording from revision markup already present.

The installed `executeBatch()` declarations describe `revisionChanges.added`, `removed` and
`modified`, each containing complete revision records. Native revision listings carry an opaque,
part-qualified `rev2-…` ID, QName-qualified constituent keys, native IDs, scope and a resolution
status. This is a better candidate than selecting every revision with the new author's name. It
still needs executable proof: capture the exact before/after inventory, require unchanged inherited
carriers, bind the new batch to the candidate package hash, and accept/reject only the receipted
supported IDs. Same-name authors and reused numeric IDs must not consume inherited history. The
pinned
[revision implementation](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/DocxSession.Revisions.cs)
and
[registry](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/Internal/RevisionRegistry.cs)
are primary references for that later test.

Engine transaction deduplication is scoped to an open session and fingerprints the caller's declared
request. It does not replace a durable platform operation receipt, current source authorization,
database compare-and-swap or worker fencing. A fresh engine session's local revision is not an
artifact's database revision.

## Independent validation boundary

The retained legacy checker removes every paragraph matching a target phrase and checks some package
inventories as subsets. It cannot certify a repeated-target edit or complete package preservation.
Leave those reports byte-identical and use the new, separately versioned experiment to remove
exactly one authoritative part/path subtree before comparing its surroundings.

The target is an exact immutable binary hash, exact package part, expanded-QName path with
same-QName sibling indices, supported paragraph kind, full text and fingerprint. An extraction
`SourceSpan` remains historical evidence, not an OOXML command. Verify UTF-8 code-point boundaries
before translating any local range to engine coordinates; do not normalize Unicode or whitespace.
The same text at another path is a different target. Reordering or importing an external edit
creates a new version requiring a fresh binding.

For this deliberately narrow proof, all package members and content-type/relationship inventories
must agree outside the exact allowed target. Compare XML by a documented namespace-aware
representation, including meaningful text, attributes, comments and processing instructions; compare
non-XML payloads by exact bytes. Do not strip an arbitrary namespace, ignore internal IDs, remove an
entire story or whitelist a settings delta to make a failing export pass. An output report cannot
certify its own input identities: recompute them from the supplied bytes.

The implemented `exact-package-delta-v1` check covers full expected target text and everything
outside the one permitted paragraph subtree. It does not prove preservation of formatting or other
markup inside that target. A mutation that preserves visible target text but changes its run
formatting needs a separate inside-target policy; passing this validator alone is not sufficient
evidence of a safe application adapter.

OPC relationships can point outside the package, and their source, target, type and target mode are
part of their identity. Preserve permitted metadata without dereferencing external targets.
Microsoft's
[OPC relationships overview](https://learn.microsoft.com/en-us/previous-versions/windows/desktop/opc/relationships-overview)
supports this package model. The experimental inspector must reject ambiguous ZIP names, duplicates,
traversal, invalid relationship closure and malformed XML before a target is used. Bound compressed
and expanded data, entry count and execution; reject entity/DTD input instead of fetching resources.
Offline package validation is not an operating-system sandbox or permission to process client
documents.

Strict package checks, the engine-supplied Open XML validator and actual Word behavior are different
gates. No XML checker establishes pagination, visual fidelity, font rights, repair-free opening or
correct editing in Word Windows, Mac or web. Protected tracking, unsupported targets, unknown
topology and mismatched identities must remain explicit refusals.

## Smallest next engine change

Propose a read-only upstream API on the owning `DocxSession`, rather than reconstructing its IDs or
decorating and saving the source. In that same live `_doc`, enumerate the current anchor index,
resolve each supported paragraph target to its actual element, derive its owning part and
expanded-QName ancestor path, and return the private handle together with session revision, full
text and content hash. Duplicate or unresolved mappings must fail. Read operations must leave the
package, session revision and undo history unchanged. The platform supplies its expected binary hash
and structural locator and verifies every returned fact before mutation.

Expose this through the existing `DocxSessionOps`, WASM bridge and npm wrapper/types, with bounded
plain-paragraph coverage first, including paragraphs inside table cells. Do not imply support for
all headers, notes, controls or revision-bearing targets until their mappings are demonstrated.
After the change, reopen candidate bytes, derive a new binding and prove the old binding still
resolves only the old bytes. This is a proposed change, not an implemented public interface.

At the original inspection checkpoint the host had no `dotnet` command. The separate follow-up uses
an isolated pinned SDK, without installing a global command. The pinned
[`global.json`](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/global.json)
requests .NET SDK `10.0.100` with `latestFeature` roll-forward; the
[`browser-wasm` project](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/wasm/DocxodusWasm/DocxodusWasm.csproj)
targets .NET 10. Its
[build script](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/scripts/build-wasm.sh)
publishes the C# runtime and stages patched runtime assets. A reviewed follow-up must pin the actual
SDK/workload and source, rebuild C#/WASM/TypeScript together, record artifact hashes and run
upstream unit/browser checks plus our independent exact-target tests. Editing declarations or
testing stale published WASM would not prove the change.

The go/no-go remains structural binding first, then tracking policy and exact new-batch decisions,
then the existing 40-input rerun and bounded additional matrix. Candidate persistence, browser
editing and Word acceptance follow those gates. See
[ADR 0029](../decisions/0029-structural-docx-proof.md) and the
[document-editing plan](../plans/document-editing-gates.md).
