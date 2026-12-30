# ADR 0035: Scoped tracked batches and native revision receipts

Status: accepted bounded experiment; no product editing or approval release.

## Context

[ADR 0033](0033-saved-literal-candidate-proof.md) proves a bounded untracked saved candidate.
Tracked delivery additionally requires identifying only the new changes, preserving inherited
history and keeping Word's setting for future edits distinct from the operation's tracking mode.
Author-name filtering is unsafe when inherited changes have the same author.

## Decision

Keep this proof in the excluded `experiments/document-engines/tracked-batch-proof`. Reuse the
unchanged compiled source/runtime and strict package inspector. Add six deterministic owned
controls: absent tracking, bare on, explicit off, explicit true, and protected on/off. Each has an
ordinary single-run target and separate inherited same-author insertion/deletion carriers. Existing
forty legacy and four structural controls and all historical reports remain unchanged.

Create one guarded literal replacement in an atomic engine batch. Independently resolve the source
version/binary/projection/paragraph fingerprint and UTF-8 range before opening. Refuse protected
sources before engine open, stale or ambiguous input, unsupported native carriers and exhausted
revision identifiers. Compare authoritative engine inventories before/after with the batch's exact
added/removed/modified records. Require a non-null logical package hash and reject unknown or
incomplete inspection warnings; the explicitly observed execution-clock warning is a declared
non-determinism, not a legal timestamp. The logical checkpoint hash is not saved-byte SHA-256.

Independently inspect the saved package's native carriers at exact part/QName/path/ID/XML hashes.
Match new carriers to receipt keys and exact type, text, author and observed date. All inherited
carriers remain exact. Do not infer ownership from author, text or enumeration order, and do not
assume opaque engine IDs survive saving. Before a decision, reopen the exact raw saved bytes and
rebuild the registry; re-resolve native keys before every selective accept/reject in one atomic
batch. Never call accept-all/reject-all. Require complete receipts and unchanged inherited history.

### Settings derivation and independent expected trees

Retain the raw engine package, its actual byte hash and full diagnostic receipt. The engine enables
the document's tracking setting when creating revision markup. After the existing declaration-label
adapter, a separate bounded UTF-8 settings adapter may restore the original `w:trackRevisions`
subtree bytes or absence. It must prove all settings XML outside that exact child unchanged, reject
protection/unknown settings deltas and unsupported encodings, and use parser byte positions to alter
only the verified element. No original settings part is copied wholesale. Every other raw entry
payload remains untouched; final package validation still has independent authority to refuse.

The independent single-run validator constructs the complete expected target from immutable source
run formatting, the exact requested range/replacement and independently verified envelope metadata.
It predicts prefix, deletion/insertion carriers and suffix; resolution predicts the appropriate
plain runs. No candidate-supplied target tree or blanket paragraph mask is accepted. Compare the
entire expected target, all outside-target XML, namespaces, document metadata, part inventory,
binary payloads, source settings and inherited carrier XML. Raw/final tracked carrier inventories
must match exactly across derivation. Four editable controls times create/accept/reject yield twelve
required positive cases; two protection refusals are reported separately.

The tracked target deliberately remains outside the existing plain structural mapping profile. Do
not claim a new plain after-anchor for revision markup. Accepted/rejected outputs receive a new
independently resolved offline projection and newly opened session bindings. Original anchors remain
bound to original bytes.

## Alternatives and consequences

- Author filtering or blanket resolution can consume inherited same-author history.
- A successful batch without complete receipts can hide best-effort inspection failures.
- Restoring a whole settings part can erase unrelated changes; surgical restoration still requires
  strict final validation.
- Reusing session handles or old anchors across save/reopen gives the wrong authority.
- A passing revision registry alone does not prove document or Word fidelity.

Full diagnostic receipts contain session-private handles and stay only in ignored/CI-owned synthetic
artifacts. The retained Git report uses sanitized native descriptors and exact file hashes. These
are offline observations, not signed receipts, database versions, legal attribution or idempotency
guarantees. Decisions in this proof bind the exact **raw** tracked package; there is no approval of
a derived artifact. A product protocol must separately bind final bytes and transform lineage.

## Verification and remaining gates

Use actual compiled WASM, independent positive/adversarial Python controls, stale/ambiguous receipt
refusals and real failed-second-step rollback. Verify exact package/version/revision checkpoint
restoration and preservation of existing history without inferring full editor undo/redo fidelity.
Assert complete denominators before writing a passed report. Render and inspect owned original and
final controls as supplementary evidence, excluding Microsoft Word compatibility claims.

This does not adopt the engine or add product persistence, Apply, approval or download. Multiple-run
tracked edits, overlapping/inherited target revisions, grouped/ambiguous carriers, broader stories,
the full editing matrix, final-derived receipt authority, uploaded-file isolation, browser/CSP,
distribution rights and Word Windows/Mac/web remain separate gates. Durable candidate preparation
needs authorized commands, fencing, idempotency, revocation, recovery and immutable lineage.
