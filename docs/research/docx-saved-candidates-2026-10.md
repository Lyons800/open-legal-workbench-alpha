# Saved candidate and whitespace policy evidence

Checked 28 October 2026 against the retained compiled source baseline, four owned controls and the
[saved proof](../../experiments/document-engines/saved-candidate-proof/README.md). No client data,
model service or new engine dependency was used. This is primary-source investigation and actual
runtime evidence, not an inference from a vendor feature list.

## Save path

The pinned source is `JSv4/Docxodus` commit `ceb5cde9dfc767a6ecc4726e06456f15b1249213`, plus ADR
0031's retained structural API patch.
[Save(false)](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/DocxSession.cs#L813)
snapshots the session, strips projector bookkeeping through `PutXDocument`, serializes, then
restores the session snapshot. The
[writer settings](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/PtOpenXmlUtil.cs#L221)
preserve the BOM choice but use a UTF-8 encoding writer. Actual saves change the declaration
spelling from `UTF-8` to `utf-8` in document/settings/styles and the projected header. Independent
comparison beyond the first refusal found no parsed-tree, namespace, binary-part or inventory
differences in these no-op controls.

The explicit adapter records raw and derived hashes, checks a small parsed/anchored declaration
grammar and restores only the original five-byte label. It cannot restore whole original parts or
repair a changed target. Final whole-package or literal validation remains independently required.
This retains the compiled baseline; a future serializer fix requires its own source/build evidence.

## Literal text and whitespace

The pinned
[literal range implementation](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/DocxSession.Text.cs#L1483)
changes overlapping text leaves, inserts the replacement in the first matched run and marks edited
nonempty leaves with `xml:space="preserve"`. The explicit range API avoids Markdown interpretation.
The cross-run control verifies literal asterisks/straight quotes and the original bold suffix.

Microsoft's
[WordprocessingML text-space reference](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.texttype.space?view=openxml-3.0.1)
explains that the attribute controls whitespace significance and unmarked edge spaces can be
removed. This supports treating newly leading whitespace deliberately; it does not certify our
candidate in Word. V2 is a conservative engineering choice: predict the exact attribute on touched
leaves and refuse affected original leaves with ambiguous edge/default whitespace.

V1's exact-attribute policy passes 8/11 and refuses formatted numeric replacement, cross-run
replacement and deletion. Their only unexpected target-tree change is the space attribute; there is
no observed run split/coalescing, property loss or text loss. V2 passes all four no-ops plus seven
literal cases, rejecting unexpected attributes, missing expected attributes, changes on untouched
leaves, bold loss, topology changes and collateral edits. No attribute is blanket ignored.

## Limits and next experiment

These are small ordinary-main-story controls. The repeated header is preserved, never edited. The
bounded structural inspector is not complete ECMA-376 validation. Rendering original and final
controls is supplementary evidence; Microsoft Word Windows/Mac/web, tracking settings, inherited
review history, new-revision receipts, browser CSP, uploaded-file isolation and distribution rights
remain unproved. Next inspect actual revision carriers and authoritative mutation receipts using
inherited same-author/colliding-ID controls before accept/reject-new operations. Product persistence
needs a separate authorized, fenced, recoverable candidate protocol after those gates.
