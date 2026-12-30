# ADR 0067: Explicit conversation-answer publication as matter notes

Date: 4 November 2026. Status: implemented on topic; exact-head verification required. Builds on
[0061](0061-matter-assistant-and-saved-notes.md), [0063](0063-human-evidence-backed-notes.md) and
[0066](0066-matter-conversations.md).
[Primary research](../research/conversation-note-provenance-2026-11-04.md) distinguishes original
machine output, deliberate publication and human revision.

## Decision

Keep the existing modular monolith and note journal. Add an explicit **Save as note** operation on
one completed, answered conversation turn. The user edits title and prose before saving. The
creator-private conversation is not shared; the new note is deliberately published to matter members
who currently have access to every frozen source. Do not copy ancestor questions or answers.
Preserve the selected original question, answer, explanation, limitations, warnings, processor,
result identity/content digest, plan/manifest/context digests, actually supplied source identities
and literal citations as an immutable origin. Later human prose remains separate and is not
validated by those original citations.

At fresh save, compare the exact expected conversation revision/head and selected result identity
and digest under the existing thread lock. Freeze the complete source union of **all attempts
already admitted at that save**, including uncited inputs, failed/cancelled attempts and attempts
admitted after the selected answer. This conservative restriction policy is not a claim that later
attempts influenced an earlier result. A stale save requires explicit inspection of the current
binding; retain the user's prose but never silently rebind it. No provider request occurs.

Later thread growth does not change an existing note's immutable origin or source union. Exact
receipt replay checks the original creator and command, then reauthorizes the frozen note's own
union rather than retroactively adding later conversation sources. Fresh saves still require the
complete current conversation authority. Saved note reads, revisions and source inspection require
current matter and frozen source access, not permission to read its creator's private conversation
or permission to execute a processor. Losing any frozen source conceals the entire note, including
its summary, prose, citation and exact receipt.

## Compatibility and bounds

Add nine new named wire contracts, including a schema-3 conversation note origin/version and a v3
union for old and new note versions. Old v1/v2 schema bytes, meanings and routes remain fixed. Old
routes exclude/refuse new notes; a wider source union must never be projected into a legacy
four-source result shape. Existing manual/evidence note creation remains with its original owner.
The new v3 read/revise boundary composes that owner's existing authorization for legacy formats.

The frozen union is bounded at 500 document versions, each with one unambiguous exact extraction
binding. Only up to 32 supplied source versions and 16 actual citations appear in the copied
original answer. Metadata-only authorization holds the entire source union; resolve cited genuine
complete extractions sequentially before save. Verify document/full-text digests, half-open UTF-8
byte coordinates, literal quotations and hashes. Do not load 500 complete bodies or manufacture
truncated extractions. Source inspection loads one actual source after full-union authorization. The
ledger returns at most 100 compact summaries; full prose/history are fetched only for a selected
note. Notes retain at most 100 human versions.

## Persistence and concurrency

Migration 23 adds one immutable `matter_note_conversation_origins` relation with FKs to the note,
conversation, selected turn/result and save head. It extends the existing deferred note guards while
preserving historical migration bytes and old evidence/journal checks. An immediate creation guard
requires the current revision/head; later note revisions deliberately keep the original cut.
Deferred guards compare every copied result field and recompute the dependency union from admitted
plans through the save revision. Every note version keeps exactly that origin and union. The
constrained application role receives SELECT/INSERT only on the new relation.

Creation uses thread lock → current source authority → principal-scoped operation lock → note
identity lock. A previously committed receipt takes its frozen-note authorization path before the
operation lock. Revision uses frozen source authority → operation lock → note row lock and expected
version. The note version, immutable links, operation receipt and outbox event commit atomically.
Same command replay returns its original applied version even after later prose revisions; changed
intent conflicts. This local receipt does not claim exactly-once external effects.

Reuse the existing Notes and Assistant surfaces. Provide a compact inline draft, explicit sharing
copy, collapsed provenance/source disclosure and lazy citation inspection. Unknown acknowledgements
retain the exact command; current access is rechecked before reconciliation. Focus/visibility
transitions conceal stale private content while authority is rechecked. A source-authorized
colleague can inspect the published origin without being shown a return link to someone else's
private thread.

## Alternatives and consequences

Copying only cited inputs would weaken inherited restrictions. Saving a legacy note would discard
conversation context/version semantics and exceed old bounds. Sharing the entire conversation would
expose unrelated private work. A new provider conversation, service, framework or hosted storage
would add dependencies without solving this local work-product boundary. These alternatives are
rejected. Publishing edited prose still requires human legal judgment; mechanical provenance does
not establish proposition support or legal accuracy.

## Verification

Use compiled/browser contract parity and domain/application invariants, real isolated PostgreSQL
with constrained roles and authenticated HTTP, Unicode citation inspection, stale/result mismatch
refusals, source revocation including uncited dependencies, colleague access without thread access,
concurrent revisions, exact replay and later-thread independence. Run the complete built CSP/Vite/
forwarded browser suite with retries disabled. Native recovery preserves genuine historical runtime
closures and schema 22 → 23 plus fresh repository restore. Actual container process restart and
encrypted fresh restore belong to exact-head CI; no local mock substitutes for that evidence. Firm
identity, native Word, qualified legal usefulness and pilot acceptance remain separate gates.
