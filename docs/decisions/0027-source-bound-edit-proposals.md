# 0027 Source-bound edit proposals

Status: implemented bounded manual proposal boundary. DOCX editing, proposal application, generated
artifacts, Word tracked changes and delivery approval remain separate milestones.

## Context

A finding can explain a source issue but cannot retain a proposed exact replacement. Extending the
immutable finding's version-1 content or silently changing its cited passage would invalidate its
decision history. Repeated quotations and Unicode make text searches unsuitable edit identities. The
[primary-source research](../research/source-bound-proposals.md) distinguishes representation
selectors from application of an actual Word revision.

## Decision

Keep proposals inside the owned reviews module and shared case transaction. A proposal has one
immutable header: review ID, finding ID/content version, input-set digest and the complete existing
stored `SourceSpan`. The selected span must already belong to that finding and match a frozen case
input. Resolve its authoritative original/extraction metadata, text hash, byte boundaries and exact
quote before committing. A matching literal at another position is a different target. Subsequent
versions cannot retarget a proposal.

Each append-only content version retains exact replacement text, its UTF-8 SHA-256, rationale,
server-authored actor/time and shared review revision. Preserve whitespace, line endings and Unicode
without normalization. An empty replacement proposes deletion of the entire selected nonempty span.
Refuse replacement equal to the original; refuse a revision with unchanged content and rationale.
Reject unpaired surrogates, U+0000 and byte/character overflow before database writes. The
extraction target is not a structural OOXML binding, and no fuzzy mapping is performed.

Decisions append `unreviewed`, `accepted` or `rejected` against the exact latest content version and
input-set digest. Historical versions remain inspectable but cannot receive new decisions in this
bounded profile. Revising creates a new unreviewed version while retaining all earlier decisions.
Accepting a proposal records a human preference; it does not apply text, certify correctness,
approve a work product or authorize export/delivery.

Every create, revise and decision checks the shared review expected revision, locks the case and
advances it once. Existing finding, finding-decision and assessment promotion mutations share this
CAS. Full current firm, principal, matter and **every** frozen source grant authorize the new read
and command paths, including uncited inputs and successful command replays. No source restriction is
replaced by matter membership or a remembered browser view.

Commands carry a client operation UUID scoped to the authenticated principal and review. The server
stores a canonical request digest and immutable receipt in the same transaction as content, case
revision and outbox. Fresh authorization precedes receipt lookup. Exact replay returns its original
receipt and a freshly authorized current workspace without advancing the case again. Changing the
operation kind, target, text, rationale, decision or expected revision with the same UUID conflicts.
An operation UUID in another review has independent scope and exposes no unrelated receipt. Network
or server failure after submission is an unknown outcome; clients retry the exact command or
reconcile it, and never manufacture a new operation for an uncertain command.

Use additive schemas and routes under `/api/matters/:matterId/reviews/:reviewId/edit-proposals`: GET
reads `{workspace}`; POST creates; `/:proposalId/versions` and `/:proposalId/decisions` append.
Mutations return `{workspace,receipt}`. Existing `review-detail`, findings and decisions retain
their version-1 schemas; only the case revision advances. JSON Schema generation remains canonical.

Retain at most 100 headers, 500 total versions and 1,000 decisions per case. Replacement text is at
most 12,000 code points and 48,000 UTF-8 bytes; rationale is at most 4,000 code points/16,000 bytes;
a decision note is at most 2,000 code points/8,000 bytes. The serialized JSON array of all retained
headers, versions and decisions must fit 1 MiB. Capacity rejection happens before inserts and leaves
revision/history unchanged. A successful receipt replay consumes no new capacity. This complete
bounded read has no silent truncation; pagination requires a later explicit contract.

Migration 9 adds immutable header, version, decision and operation tables, foreign keys, exact
stored-target validation and deferred contiguous-version/nonempty-header checks. The constrained
application role gains SELECT/INSERT only for these records. No new dependencies, hosted services,
processing permissions, parser invocation or generic artifact registry are introduced.

## Alternatives and consequences

Mutable findings would erase decision bindings. A generic patch registry would introduce unused
abstractions before an actual editable artifact exists. Fuzzy quotation matching could select the
wrong repeated clause. A separate proposal revision would allow races with case changes. Reject
these approaches; preserve the source/review kernel and add a structural editing adapter only after
its independent adoption and fidelity gates.

The complete bounded history read is simpler to audit but intentionally limits large collaborative
cases. Shared case CAS may conflict on unrelated findings; users refresh before a new command. There
is no live collaboration or supported installation claim in this change.

## Verification

Pure tests cover exact Unicode and hashes, deletion, immutable targets/content, version reopening,
stale case/version rejection and invalid text. Real disposable PostgreSQL tests cover repeated
literal positions, replay after repository reconstruction and later mutations, full-lineage
revocation, cross-case/matter/firm isolation, concurrent decisions, append-only database guards,
atomic outbox rollback and history-byte capacity. HTTP tests cover no-store authenticated reads,
server-owned fields, wire compatibility, API reconstruction with a persisted session, exact replay
and neutral revocation errors. Browser verification exercises the actual built CSP and Vite flows;
see the delivery record for final counts and visual scope.
