# Matter conversations

Implementation is on the topic branch; exact-head verification and draft PR evidence determine
readiness. [ADR 0066](decisions/0066-matter-conversations.md) records the boundary and
[research](research/multi-turn-evidence-2026-11-04.md) explains the context strategy.

In a matter's Assistant, choose **More actions → New conversation**. Write a first question and
preview its context. The saved preview identifies the current source search and exact literal
passages. Inspect the configured processor and request an answer explicitly. A follow-up stays in
the same chronological thread and has its own preview; earlier answers and retained source passages
are then included as declared context. The independent selected-document and retrieved-question
workflows remain available.

Conversation history is private to its creator. Matter membership and each contributing source
restriction are also checked on every operation. A source considered but not cited still restricts
the thread. Losing one such source hides the whole affected thread rather than exposing earlier
prose or a citation through a weaker route. An explicit [Save as note](conversation-notes.md) action
publishes one answered result with a frozen source binding; it does not share the conversation.

A citation opens the immutable document/extraction version and exact UTF-8 quotation range. Earlier
answer prose is context, never source evidence. A follow-up can reuse retained literal passages when
a pronoun-only question has no useful fresh search terms. Incomplete or capped retrieval cannot be
sent. A missing search result does not establish that a legal obligation or clause is absent.

The thread admits at most eight attempts and one pending attempt at a time. Failed or cancelled
attempts stay visible but do not become model conversation context. Their source restrictions stay
in effect. An uncertain dispatch blocks continuation; refresh its status or start a new conversation
rather than repeatedly requesting the same answer. A lost acknowledgement retains the original
command identity for exact replay. A stale preview requires a fresh preview and keeps the local
draft.

Context has explicit limits: 500 disclosure dependencies, 32 supplied source versions, 32 KiB of
literal passages and 64 KiB of serialized transcript, plus the configured processor's actual request
limit. Nothing is silently truncated, summarized or replaced. Start a new conversation if a limit is
reached. Retained transcript fields are declared in the request: question, outcome/reason, answer,
explanation and limitations with their turn number. Prior warning/citation records are not copied
into that transcript; canonical source materials and current citations remain separate.

## API

All paths are under `/api/matters/:matterId/assistant/conversations`, require an authenticated
session and use no-store responses. Mutations also require the existing trusted request origin.
Questions and private context do not belong in URL parameters.

| Method and suffix                                        | Operation                                                                       |
| -------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `POST /`, `GET /`                                        | Create an idempotent private conversation or list compact authorized summaries. |
| `GET /:conversationId`                                   | Read the exact chronological thread and per-turn retrieval proofs.              |
| `POST /:conversationId/plans`                            | Freeze a preview against expected revision and head.                            |
| `GET /:conversationId/plans/:planId`                     | Inspect the exact saved preview.                                                |
| `GET /:conversationId/plans/:planId/preflight`           | Inspect current complete-scope processor approval without sending.              |
| `POST /:conversationId/turns`                            | Admit the exact approved plan/configuration and append atomically.              |
| `GET /:conversationId/turns/:turnId`                     | Inspect current execution and immutable bindings.                               |
| `POST /:conversationId/turns/:turnId/cancel`             | Request an idempotent cancellation.                                             |
| `GET /:conversationId/turns/:turnId/result`              | Read the independently validated immutable result.                              |
| `GET /:conversationId/turns/:turnId/sources/:documentId` | Inspect one exact source under complete current thread authority.               |

The same `LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED` switch and processing profile approvals govern
execution. No new hosted service is required; credentials remain only in the optional model-worker
composition. All three assistance subjects share the existing budget journal. Synthetic test peers
are separate from production configuration and do not establish model quality or firm acceptance.

Schema 23 requires the documented stop-all-runtime migration and complete binary replacement. See
the [upgrade guide](../ops/self-host/compose/upgrade.md); mixed-version operation is unsupported.

The bounded [editor continuity contract](decisions/0068-conversation-editor-continuity.md) preserves
same-owner question/note editing position through successful access rechecks. Its implementation and
exact-head browser verification remain required; native undo across remounts and actual OS IME
acceptance are separate.
