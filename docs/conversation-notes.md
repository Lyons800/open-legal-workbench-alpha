# Save a conversation answer as a matter note

Implementation is on the topic branch; exact-head tests and draft PR evidence determine readiness.
See [ADR 0067](decisions/0067-conversation-answer-notes.md) and
[research](research/conversation-note-provenance-2026-11-04.md).

On a completed answered conversation turn, choose **Save as note**. Edit the title and note body,
inspect the source binding if needed, then select **Save note**. Saving deliberately shares the note
with matter readers who can access every bound source. The private conversation and its other
questions and answers stay private. This operation does not request another model answer or export
or approve a document.

The original answer, qualifications, processor, result/version digests and exact citations remain
available separately in Notes. Your edited prose does not automatically acquire support from those
citations. Revisions create attributed versions and preserve the original source binding. A citation
opens one immutable extraction and its exact UTF-8 quotation. Uncited bound sources also restrict
the note.

A fresh save binds the complete conversation scope at its displayed revision/head, including
attempts admitted after the selected answer. If the conversation changes while you edit, your prose
stays in the draft. Choose **Inspect current binding**, review that source disclosure, then
explicitly save. Later turns after a successful save do not change that note's binding. A lost
acknowledgement keeps the same command for exact retry; it must not create a second note. Losing any
frozen source access hides the affected note and its citations. A colleague needs every frozen
source but does not need access to the private conversation. Processor execution can be off while
saved notes remain usable.

## API

All paths require an authenticated session and no-store responses. Writes require the existing
trusted request origin. Questions/prose and source identities do not belong in URL query parameters.

| Method/path under `/api/matters/:matterId`                          | Purpose                                                                                       |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `POST /assistant/conversations/:conversationId/turns/:turnId/notes` | Publish the exact selected answer with edited prose and expected revision/head/result digest. |
| `GET /notes-v3`                                                     | List up to 100 compact currently authorized note summaries.                                   |
| `GET /notes-v3/:noteId`                                             | Read exact immutable version history for a selected note.                                     |
| `POST /notes-v3/:noteId/versions`                                   | Save a human revision using expectedVersion and operationId.                                  |
| `GET /notes-v3/:noteId/sources/:documentId`                         | Inspect one exact source under the complete frozen union.                                     |

The creation command supplies noteId, operationId, title, body, expectedConversationRevision,
expectedHeadTurnId, resultId and resultContentSha256. The server resolves all source identities,
origin and citations itself. Clients cannot submit a replacement origin or a smaller source subset.
Old v1/v2 routes keep their existing formats and never return a stripped schema-3 note. Their
existing manual/evidence creation routes remain available; v3 adds compatible reads/revisions.

Schema 23 requires stopping all runtimes, taking custody of a verified backup, explicit migration
and complete binary replacement. See
[the administrator upgrade guide](../ops/self-host/compose/upgrade.md). Mixed-version operation is
unsupported. Recovery tests use synthetic data and establish mechanical behavior, not legal accuracy
or firm installation acceptance.
