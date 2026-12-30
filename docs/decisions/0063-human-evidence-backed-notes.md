# ADR 0063: Human-selected evidence in matter notes

Date: 3 November 2026. Status: accepted implementation; topic-head verification required. Builds on
[ADR 0004](0004-document-evidence-identity.md), [ADR 0061](0061-matter-assistant-and-saved-notes.md)
and [ADR 0062](0062-matter-source-content-search.md).

## Context and decision

A lawyer can already capture a literal passage as ordinary evidence and keep an attributed note. The
missing operation is deliberately attaching that evidence to human-authored work. Add this operation
to the existing matter note owner. It requires no model, external processor, new service, dependency
or generic knowledge registry.

The new note freezes one through sixteen unique saved evidence records and their complete inherited
source union. Keep the existing four-source bound. The server resolves selected evidence UUIDs; a
caller cannot submit replacement quotations, coordinates, sources or an Assistant origin. A bounded
preflight reveals the resolved evidence and full source union before explicit creation. Creation
resolves and authorizes them again under the same transaction that writes the note and receipt.
Bound the combined selected quotations to 65,536 UTF-8 bytes. Refuse excess after complete source
authorization; do not truncate quotations or reveal a denied selection's size through a budget
error. This is a local note payload limit, not a model context or processing permission. Canonical
source verification is independently bounded to 5 MiB per extraction and 20 MiB for the four-source
union. It must not apply the Assistant's 65,536-byte full-context processing ceiling to a human
note's source documents; a short quotation from a larger supported source remains usable.

## Exact binding and interpretation

Each retained evidence span binds its existing UUID, original document/extraction UUIDs, original
and text digests, literal quotation and digest, and half-open UTF-8 byte range. Independently
resolve the span against its canonical immutable extraction. Preserve repeated occurrences,
whitespace, emoji and combining characters. Never search for a convenient equivalent, switch to a
latest extraction, or derive an anchor from presentation text.

The complete dependency union includes restrictions inherited from the evidence's originating
assessment or review table, including uncited sources. Resolve those dependencies through the
existing evidence policy. Reject excess sources explicitly instead of truncating them. Two
incompatible extraction references for the same source cannot silently collapse into one binding.

The author supplies editable title and body prose. Human-selected evidence is separate provenance,
not a machine answer or certification that each quotation supports the prose. The note's content
digest binds both the prose and immutable evidence/source provenance. Later attributed revisions
retain the selected spans and complete union. Selecting different evidence requires a new note; this
operation cannot retrofit an existing source-free or Assistant-origin note.

## Compatibility and persistence

Preserve every existing named v1 schema and its meaning. Add explicit v2 note read, detail and
mutation contracts that accept unchanged legacy note versions and the new human-evidence version.
The new version has `schemaVersion: 2`, `origin: null` and a nonempty typed evidence collection. Do
not extend the v1 closed-object schema, strip evidence for old readers, fabricate an Assistant
origin, or overload a plain source binding as a human citation.

Use `/api/matters/:matterId/notes-v2` for the new read and creation boundary, with explicit evidence
preflight, version revision and owner-authorized source inspection routes. The old v1 list excludes
new-format notes; v1 detail, revision and source routes refuse them. V2 readers continue to handle
legacy manual and Assistant-origin notes. Existing manual/Assistant creation remains available
through its unchanged v1 command.

Migration 20 extends the existing append-only journal with immutable evidence links and database
constraints. Creation, evidence/source references, attributed version, principal-scoped operation
receipt and outbox event commit atomically. Preserve migrations 1–19, existing identities and all
old wire schema bytes. Give the constrained runtime role only the necessary new table privileges.

## Authority, concurrency and recovery

The complete frozen source union authorizes preflight, creation, list/detail/history, source
inspection, revisions and receipt replay. Hold authoritative current permission through local
commits. Matter membership and access to the quoted document alone do not authorize derived work.
Revoking an uncited dependency hides the note and all its retained source content. If subsequent
table history introduces dependencies outside the frozen union or its supported bound, hide that
note rather than weakening its lineage or failing the entire unrelated note list.

Reuse principal-scoped operation UUIDs, immutable argument hashes, original applied-version receipts
and expected-version compare-and-swap. Replaying the same command returns its original receipt after
later revisions; changed intent conflicts. An unconfirmed browser write retains its exact operation
and blocks competing changes until explicit reconciliation. Never invent a new command to resolve an
unknown outcome.

Keep title/body limits of 200/12,000 characters and the one-hundred-version bound. The UI uses the
existing Notes workspace with an explicit saved-evidence picker, resolved source disclosure and
exact passage inspection. Hide stale cached disclosures while rechecking access. Matter/principal
changes, sign-out and newer selection intents fence late responses. Dirty drafts, conflicts and
unknown writes retain their existing explicit recovery behavior.

## Verification and consequences

Require domain/contracts, constrained-role PostgreSQL and real HTTP tests for exact Unicode spans,
foreign/missing/duplicate evidence, inherited source unions, over-budget selections, changed intent,
old receipt replay, concurrent revisions and revocation races. Verify legacy v1 behavior and old
schema bytes rather than simply updating consumers until they compile.

Exercise the complete saved-evidence → human note → revision → reload → exact passage workflow in
controller-owned built-CSP, Vite and forwarded browser installations. Cover obsolete picker and
preflight responses, hidden-pane revocation, principal switches and lost acknowledgements. Inspect
desktop, tablet and phone layouts in the incumbent design system.

Preserve genuine earlier schema transitions against their original implementations. Pin original
schema-19 source `eedc9bc909ad6b153871a1e05710a1097ebf43e5` for a populated 19 → 20
upgrade/rollback/restart/fresh-restore rehearsal. Packaged native/container/Compose workflows must
retain both old notes and new exact evidence provenance. Synthetic engineering proof does not
establish legal support, Word fidelity or a deployed firm installation.
