# ADR 0066: Private multi-turn matter conversations

Date: 4 November 2026. Status: implemented on the topic branch; exact-head verification required.
Builds on [0061](0061-matter-assistant-and-saved-notes.md) and
[0065](0065-automatic-matter-retrieval.md). Research and limits are recorded in the
[multi-turn evidence checkpoint](../research/multi-turn-evidence-2026-11-04.md).

## Decision

Add creator-private retrieved conversations inside the existing matter Assistant. Preserve the
independent selected-document and retrieved-question workflows. Use the modular monolith, existing
processing configuration, Assistant execution ledger, shared budget guard, leases, fences, dispatch
intent and raw-response receipts. No new hosted service, credentials in the API, provider-managed
conversation, mandatory SDK or model query-rewrite layer is introduced.

A conversation has a linear immutable turn journal, exact head and revision. At most eight attempts
may be admitted, with one nonterminal attempt at a time. A preview freezes the current question,
exact revision/head, ancestor identities, observed statuses, result digests, retrieval proofs and
canonical passage descriptors before the user inspects it. Admission atomically compares that
snapshot, appends the turn and creates the ordinary run/outbox/operation receipt. Concurrent tabs
must create a new preview; history cannot be attached after approval.

Answered and unassessed completed results become explicitly labelled transcript context. Failed and
cancelled attempts remain visible and are explicitly excluded from model context. Their complete
source dependencies remain part of the conversation's authority. An unknown outcome blocks new plans
and cannot be cancelled into a known result in this version. The user can start a new conversation;
the shared uncertain budget hold remains reserved. Recovery never automatically resends a possibly
sent request.

## Evidence and context

Fresh retrieval uses the current verbatim question and existing canonical passage profile. Retained
literal evidence permits a follow-up when fresh retrieval has no matches or searchable terms. Capped
scope, incomplete indexing and unsupported/excessive queries remain nondispatchable. No standalone
retrieval outcome is weakened. Previous answers are context, never legal evidence.

The schema-3 internal manifest uses `matter-conversation-passages-v1`, with an explicit conversation
plan rather than a top-level standalone retrieval field. Retained canonical excerpts are loaded from
genuine complete extraction records sequentially: verify original/full-text digests, exact UTF-8
boundaries, literal bytes and quotation hashes, retain bounded passage materials, then discard the
full body. Never manufacture a shortened extraction with a full-text digest. Repeat resolution at
dispatch and fenced publication. Citations must uniquely locate within actually supplied segments,
including retained passages; text elsewhere in the same original is not citable.

The complete unique disclosure union is bounded at 500 source versions. An accessible 501st cap
sentinel causes an atomic context-limit refusal, never silent omission. Supplied context is bounded
at 32 versions, literal excerpts at 32 KiB, and the explicit serialized transcript at 64 KiB. The
complete provider request must also fit configured input and fixed transport limits. Overflow
refuses the turn without hidden truncation, summarization or convenient passage skipping. These are
engineering limits, not empirically optimal legal settings. The exact transcript projection must
remain inspectable; do not imply that omitted result fields were sent.

## Authority and compatibility

Every list/read/replay/preview/preflight/admission/status/result/source/cancel action requires the
creator and current matter authority plus every contributing source, including uncited sources and
failed/cancelled attempts. The same complete union governs processing approval, worker dispatch,
validation and publication. Lock the policy revision before sorted source locks. Listing returns
compact authorized summaries; it does not duplicate hundreds of source references per item.

Underlying retrieval plans and conversation wrappers are created atomically. Standalone retrieval
routes cannot expose or replay a conversation-owned subplan under a narrower authority union. Legacy
Assistant routes exclude schema-3 runs even when their supplied source count is small. Existing note
adoption and the database origin guard reject conversation runs; no copied citation subset may erase
ancestor restrictions. Sharing, branching, editing/regeneration and note adoption are separate
future decisions.

New endpoints under `/api/matters/:matterId/assistant/conversations` have separately named closed
contracts. Plan preflight is a pure GET. Client commands contain only explicit IDs, question and
exact preview/configuration bindings; clients cannot submit a transcript or authoritative source
context. Named legacy contracts retain their meanings.

## Interface and operation

Use the pinned Ace Lightbound/Langdock workspace direction and existing shadcn/Radix primitives:
quiet chronological messages, a bottom follow-up composer, collapsed history and optional context
inspection. Keep the source inspector and exact citation links. Enter through More actions → New
conversation, with distinct URL identity. Preview and answer remain separate explicit operations.
Lost acknowledgements preserve exact command bodies; stale previews retain the local draft. Do not
claim a blocked or uncertain operation succeeded, or silently issue a second request.

Migration 22 adds the conversation journal, immutable plan/turn/operation links and stronger origin
guards. Migrations 1–21 remain unchanged. Upgrade stops every API and worker before migration and
replaces all binaries together; mixed-version and rolling operation remain unsupported. Self-host
assembly, historical upgrade, atomic failure and fresh restore must be verified against genuine
original schema-21 code and populated data before release-readiness claims.

## Verification

Require pure domain/application/contract tests, constrained-role PostgreSQL and authenticated HTTP,
owned verified HTTPS execution, all-source revocation, exact replay/CAS, Unicode citations,
failed/cancelled exclusions, retained uncertainty/budget holds, legacy route/origin refusal and
restart/recovery. Browser verification covers built CSP, Vite and forwarded paths with retries off,
including two actual turns, inherited citations, reload, access eviction, narrow widths and keyboard
focus. Require independent actual-diff review and accurate current-head evidence before handoff.
Synthetic peers establish mechanical behavior only, not comparative legal quality or firm
acceptance.
