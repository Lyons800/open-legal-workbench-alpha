# Experimental same-session structural read

`structural-api.patch` modifies Docxodus source pinned at
`ceb5cde9dfc767a6ecc4726e06456f15b1249213`. It retains the upstream MIT notices. The patch is a
local experiment, with no upstream publication, production dependency change or engine adoption. The
build receipt binds the source archive, patch, selected toolchain and actual compiled outputs.
Changing a TypeScript declaration alone would not establish this capability.

## Read boundary

The new `DocxSession.GetStructuralParagraphs(expectedVersion)` operation returns a versioned,
bounded snapshot through `DocxSessionOps`, manually serialized JSON, the WASM `JSExport` bridge and
`DocxSession.getStructuralParagraphs(expectedVersion)` in the npm wrapper. The result contains:

- `schemaVersion: 1`, `profile: "main-plain-paragraph-v1"` and the current session `version`;
- supported `paragraphs` with the private `anchorId`, actual `partUri`, `nodeKind: "paragraph"`,
  root-to-node expanded-QName `path`, exact `visibleText`, its UTF-8 `textSha256`, and the engine's
  existing live-subtree `contentHash`;
- explicit per-paragraph `refusals`, using `unsupported_part`, `unsupported_ancestry` or
  `unsupported_content`.

Each path step contains `namespaceUri`, `localName` and the one-based `sameNameIndex` among element
siblings with that exact expanded QName. Root steps have index one. Namespaces are compared as
namespace URIs, independently of prefix spelling. No source-binary identity is inferred: the caller
must independently bind and verify the exact original bytes. Session revision is not a platform
artifact revision or durable compare-and-swap token. Engine `contentHash` is its existing guard, not
a claim about the independent validator's XML fingerprint.

The operation reads an already prepared, current index belonging to the same live session and
resolves each canonical handle through that index's `AnchorTarget.Resolve(_doc)`. It verifies unique
live-node ownership before deriving the path from the actual element's ancestors. Verified aliases
of the same canonical part/Unid are deduplicated; conflicting handles, duplicate live IDs,
unresolved handles and eligible live paragraphs absent from the index fail the entire read. It never
searches for the text, pairs independently enumerated lists by ordinal, reconstructs private hashes
or attaches new public identifiers.

The constructor's initial projection can supply the prepared version-zero index. Otherwise the
caller explicitly invokes `project()` before reading. This read does not call `AnchorIndex()` or
`Project()` internally: those existing preparation operations can assign bookkeeping attributes or
flush XML. An absent or stale prepared index fails with `structural_index_not_ready`. The read does
not save, mutate XML, increment session version, or record/consume undo or redo history.

## Supported scope and refusals

The profile accepts main-story paragraphs directly in `w:body`, or in one ordinary
`w:body/w:tbl/w:tr/w:tc` level. Paragraph children must be `w:pPr` or plain `w:r`; run children must
be `w:rPr` or `w:t`. A deliberately small leaf-formatting vocabulary permits paragraph style,
keep/widow settings, spacing, indentation and alignment; run properties permit bold/italic,
underline, colour, font size, font choice and language. Unknown properties, nested property content,
generated numbering and non-paragraph projected kinds are refused.

Table/cell/row property containers must be empty for this first profile. Thus merged topology,
ancestor property revisions and unproved table formatting are excluded. Headers, footers, notes,
controls, nested tables, field carriers, tracked content, annotations, drawings, tabs and breaks are
not supported targets. These are explicit capability limits, not proof that the underlying document
has been normalized or that those structures may safely be edited.

The operation fails without a partial snapshot above 10,000 canonical paragraph anchors, 100,000
main-part XML elements, depth 64 or 1 MiB of aggregate exact visible-text UTF-8 bytes. Expected
versions must be nonnegative JavaScript-safe integers; the WASM bridge checks the incoming double
before conversion. A mismatched version fails with `structural_version_mismatch`; disposed sessions
follow the existing query convention and throw. The session retains the upstream single-threaded
calling contract; this API does not add cross-thread synchronization.

## Behavioral checks

The maintained C# tests exercise repeated sibling and table-cell paragraphs, an identical header
passage, exact Unicode and UTF-8 hashes, JSON transport, canonical projection aliases, stale and
unprepared sessions, disposal, duplicate live IDs, unsupported controls/revisions/tabs, nested
property content, ancestor revision carriers, and aggregate output bounds. Read-only checks compare
package checkpoints, live XML, session version and undo/redo counts, including a nonempty redo
history. Local fixture construction can use the upstream raw internals; the read under test does
not.

The independent platform harness must exercise the newly compiled WASM and wrapper, compare paths
and text hashes against separately inspected original packages, and retain refusals. Native C# tests
alone do not prove that the browser-runtime bridge contains the change. The old published runtime
and its no-go result remain a separate unchanged control.

This read does not apply a proposal, save a candidate, prove inside-target formatting preservation,
restore revision-recording settings, receipt a revision batch, establish browser CSP or runtime
confinement, or certify Word behaviour. Those gates remain open after successful structural mapping.
