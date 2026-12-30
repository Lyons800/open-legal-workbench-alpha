# Matter conversation interface

The conversation surface extends the approved Ace Lightbound/Langdock working canvas with a real,
chronological thread. Independent questions, retrieved questions and notes retain their existing
routes and meaning. More actions → New conversation is the additive entry point.

## Working composition

A quiet first-question composer becomes a bottom follow-up composer after the first admitted turn.
Questions and answers remain chronological, with compact source filenames and explicit exact-source
inspection. Literal quotations, explanations, limitations, source warnings and historical context
are disclosed on demand rather than expanded throughout the thread. History starts closed and uses
the authorized first admitted question to distinguish threads. A source or historical context
inspector replaces the work pane on smaller screens and returns keyboard focus to its trigger.

The new question stays local until Preview context. That action durably freezes the expected thread
revision, exact completed messages and whole canonical evidence passages; it does not dispatch to a
processor. The inspected processor, its declared location, model, policy reference and response
storage setting remain available before the separate Request answer action. The collapsed composer
summarizes the messages and passages that will be sent. Denial and unavailability remain visible
with the picker closed. There is no automatic note adoption, sharing, branching or regeneration.

## Exact state and recovery

Conversation, turn and context preview links have separate identities under `mode=conversation`.
Malformed or mixed resource identities cannot select a saved legacy object. A turn link selects a
historical position for inspection while any follow-up appends only at the current head.

Each preview, admission and cancellation retains its exact operation IDs and request body through
uncertainty. Retrying confirms the same operation; polling and page reload never resend it. A
same-owner session recheck preserves pending operations. Identity changes and lost source authority
evict the whole thread, pending data and open inspectors. Full dependency authority includes uncited
sources and failed or cancelled attempts; partial readable history is never substituted.

Completed answered and unassessed turns contribute explicitly named messages and canonical source
passages. Failed and cancelled attempts remain visible but their messages and newly selected
passages are excluded from follow-up context. Their source restrictions remain. Unknown outcomes
block continuation and require a new conversation in this version. Context limits refuse new
requests instead of trimming earlier messages or evidence.

## Review decisions

| Before                                                       | After                                                                     | Why                                                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Every answer expands its full quotations                     | Compact source rows with quotation disclosure and exact-source inspection | Keep the working thread readable while preserving literal evidence.                   |
| A standalone discard action follows every draft              | Quiet discard control in the composer toolbar                             | Preserve recovery without adding another prominent row.                               |
| Same-owner Activity cleanup invalidates mutation generations | Only explicit owner/authority boundaries invalidate exact commands        | A session recheck must not strand a pending operation.                                |
| A generic title identifies every saved thread                | Authorized first admitted question labels History                         | Distinguish conversations without persisting question text in an unbound draft title. |

## Verification

Use fresh owned conversation installations for built CSP, Vite and forwarded localhost surfaces,
zero retries and unchanged processing limits. Conversation cancellation retains genuine dispatching
budget holds, so it has its own project cohort. Run one browser controller on this shared host with
a private disk-backed temporary directory. Capture empty, answered/follow-up, preview context and
exact-source screens at 1440, 820 and 390 pixels. Check source focus return, literal Unicode,
uncertain command replay across session recheck, whole-thread eviction and current-head
continuation. These synthetic checks do not use the live preview database or send to an external
model provider.
