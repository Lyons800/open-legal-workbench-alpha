# Tracked native-batch preservation proof

Owned offline experiment, excluded from the product dependency graph. Read
[ADR 0035](../../../docs/decisions/0035-tracked-native-batch-proof.md). No Apply, artifact approval,
download, general editor or Word compatibility is enabled.

After the existing explicit [pinned build](../live-session-proof/README-build-notes.md):

```sh
pnpm document:tracked-proof
pnpm document:tracked-proof -- --record
```

Six new deterministic controls retain the original forty and four structural hashes: tracking
absent, bare on, explicit off, explicit true, protected on and protected off. Every source includes
a separate ordinary target and inherited insertion/deletion with the same author as the new batch.
The four editable inputs each undergo tracked replacement, accept-new and reject-new: **12 required
positive cases**. Both protected inputs refuse before engine open and are counted separately.

`engine.mjs` uses exact source/range guards and an atomic tracked batch, checks complete
before/after inventories against added/removed/modified receipts, and refuses unknown inspection
warnings or a missing logical package hash. The known date-clock warning remains explicit. Selective
decisions reopen exact raw candidate bytes, match native part/family/QName/ID and current registry
metadata, then re-resolve the live ID before each atomic step. Author equality never selects a
revision.

`opc.py` independently derives native carriers from actual ZIP/XML, verifies source binding and
receipt correspondence, then constructs the exact expected target from the original single run,
range/replacement and verified envelope attributes. All formatting, target topology, inherited
carrier XML, settings and outside-target package content are checked. The tracked target is outside
the plain structural profile; only accepted/rejected outputs receive a fresh plain projection and
new-session bindings. No original anchor is reused as after-version authority.

The raw engine enables document tracking. Derivation uses the existing declaration-label adapter,
then `settings.py` restores only the verified original tracking element bytes or absence. It parses
both packages, requires an explicit one-byte UTF-8 profile and exact settings outside that element,
refuses protection/unknown deltas, and leaves all other raw payloads untouched. The independent
final checker must still pass. Raw receipts bind raw package hashes; final-derived approval needs a
separate product protocol.

Every run has a fresh owned directory under ignored `.artifacts/docx-tracked-batch-proof/`. Full raw
receipts/requests contain private session handles and synthetic source text; CI retains only the
explicit owned synthetic bundle for seven days. The Git report contains sanitized native metadata,
exact receipt-file hashes and validation results, with no executable session handles. Execution
dates and resulting bytes can differ across runs. Offline version identities and logical checkpoint
hashes are not durable versions, signed receipts or saved-byte hashes.

Tests include complete package rollback after a failed second step, existing history retention,
stale guards, protected source refusal, duplicate/forged native keys, incomplete receipts, unknown
warnings, revision-ID exhaustion, collateral formatting/settings changes and encoding-aware adapter
refusal. No complete undo/redo package fidelity claim follows from history-retention checks.

Multiple-run tracked targets, overlapping/inherited target revisions, ambiguous/grouped carriers,
headers/notes, broader corpus/Word checks, uploaded-file confinement, CSP and distribution rights
remain unproved. No default dependency, compiled runtime, source patch or historical report changes.
