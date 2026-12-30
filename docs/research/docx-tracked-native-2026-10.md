# Native tracked-batch research and limits

Checked 28 October 2026 against pinned Docxodus commit `ceb5cde9dfc767a6ecc4726e06456f15b1249213`
plus the unchanged structural API patch and actual compiled runtime. This supports
[ADR 0035](../decisions/0035-tracked-native-batch-proof.md), not engine adoption.

## Tracking settings and operation intent

Microsoft documents
[trackRevisions](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.trackrevisions?view=openxml-3.0.1)
as controlling whether subsequent document changes are tracked. Its
[documentProtection reference](https://learn.microsoft.com/en-us/dotnet/api/documentformat.openxml.wordprocessing.documentprotection?view=openxml-3.0.1)
describes independent editing restrictions. These are distinct from the native revision markup
already present. Our conservative adapter rejects protected sources before engine open.

The pinned
[EnsureTrackRevisionsEnabled](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/DocxSession.Text.cs#L1427)
creates a bare enabled setting or removes an existing explicit value while creating revision
envelopes. Switching the session mode does not restore that XML setting. The experiment separately
retains raw output and restores only the verified original subtree/absence, after proving that all
other settings XML is unchanged. The parser-byte adapter has an explicit UTF-8 profile; UTF-16 spans
cannot be scanned as ASCII. Independent review reproduced an out-of-scope UTF-16 span copying
following lexical bytes, then verified the added encoding guard refuses that case.

## Receipt authority

The
[npm batch implementation](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/npm/src/session.ts#L435)
enriches atomic results from before/after observations. Inspection failures can leave a successful
mutation with fallback/empty deltas and warnings. Therefore successful execution is insufficient:
the proof requires complete independently checked native inventories, exact added/removed/modified
correspondence, a non-null logical package hash and no unknown warnings. The known execution-clock
caveat remains explicit; timestamps and output byte hashes may differ between runs.

The
[native revision inventory and resolution](https://github.com/JSv4/Docxodus/blob/ceb5cde9dfc767a6ecc4726e06456f15b1249213/Docxodus/DocxSession.Revisions.cs#L30)
are part-aware and expose carrier keys. Opaque IDs do not encode legal ownership. Reopen exact raw
bytes, match part/family/QName/native ID and current metadata against independently inspected XML,
and rebuild the registry before every selective decision. Same-author inherited changes, grouped or
duplicate keys and identifier exhaustion require explicit treatment; never select by author or call
blanket accept/reject. Diagnostic private anchor fields are excluded from the retained Git report.

The independent expected-tree profile supports one ordinary original run and one literal nonempty
replacement. It constructs prefix, deletion/insertion and suffix with original run formatting, and
predicts the plain runs left by accepting or rejecting just the new batch. The actual twelve outputs
preserve inherited same-author carrier XML and original tracking settings; two protected controls
refuse separately. This does not prove editing inside inherited revisions or grouped native
carriers. After tracked mutation the paragraph is outside the current plain structural profile;
accepted/rejected outputs can receive fresh plain projections.

## Rollback versus editor fidelity

A real successful first mutation followed by a stale second step restores the exact atomic package,
version and revision checkpoint. A separate test preserves an existing redo operation and exact
revision inventory. After matching current-index preparation on both sides, redo checkpoint bytes
still show numbering XML serialization differences, while the engine's semantic digest matches. This
is a bounded checkpoint observation, not proof of saved DOCX or complete editor undo/redo fidelity.
Interactive editor history and Word interoperability remain open.

These helpers consume independently verified owned fixtures. They are not an untrusted upload API,
signature scheme or final-derived artifact approval protocol. Native key/hash receipts must be bound
to the actual final artifact in a separately authorized durable candidate workflow.
