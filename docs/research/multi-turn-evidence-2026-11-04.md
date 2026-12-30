# Multi-turn conversations with retained evidence

Research checked 4 November 2026. This records public research and our engineering decisions; it is
not a legal-quality or production-performance evaluation.

## What the research establishes

[MTRAG](https://arxiv.org/abs/2501.03468) evaluates 110 conversations across four domains, averaging
7.7 turns and containing 842 tasks. Its [full paper](https://arxiv.org/html/2501.03468v1) identifies
later turns, non-standalone questions and unanswerable requests as difficult cases. Passing the
whole conversation into retrieval can repeat earlier passages and underperform retrieving the
current question. Query rewriting is a separate intervention with its own errors and evaluation
requirements. These findings motivate our test categories, not claims about our implementation.

[QReCC](https://arxiv.org/abs/2010.04898) separates conversational question rewriting, passage
retrieval and answer generation. Questions may depend on earlier turns while requiring new sources.
A displayed transcript alone therefore does not establish conversational retrieval.

The
[OpenAI conversation-state guide](https://developers.openai.com/api/docs/guides/conversation-state)
describes manually supplying previous messages as context. We retain application-owned history and
resend an explicit bounded projection through the existing Responses adapter, with response storage
disabled. We do not introduce provider-managed conversation identifiers or a second custodian for
durable history. This is an architecture choice, not a claim that provider settings alone establish
confidentiality.

The
[NCSC prompt-injection discussion](https://www.ncsc.gov.uk/blog-post/prompt-injection-is-not-sql-injection)
explains why instructions in model context do not create an enforced data boundary. Previous
answers, questions, extraction notes and document excerpts remain untrusted inputs. Application
policy, canonical source resolution and independent result validation remain outside the model.

## Decisions inferred for this platform

Use the unchanged current question for fresh retrieval and retain genuine literal passages from
completed earlier turns. A pronoun-only question may use retained evidence even when its fresh
retrieval has no useful terms or matches. Refuse incomplete or capped fresh retrieval. This is a
bounded engineering strategy; it is not an implementation of the papers' evaluated query-rewriting
systems and does not establish legal completeness.

Freeze the preview against the exact conversation revision, head, prior statuses/results, source
versions and passage identities. Successful answered and unassessed results contribute explicitly
labelled conversation context. Failed and cancelled attempts remain visible but contribute no
fabricated answer. Every admitted attempt still contributes its complete source restrictions.

Cap eight attempts, 500 unique disclosure dependencies, 32 supplied source versions, 32 KiB of
literal excerpts and 64 KiB of serialized transcript. Also enforce the configured processor input
limit and the existing transport bound. These are conservative engineering limits, not measured
optimal legal settings. Refuse overflow explicitly rather than silently truncate or summarize.

Inspect citations only against canonical passages actually resent in that turn. Earlier answer prose
is context, not evidence. A literal quotation proves location, not that it supports a proposition.
Conversation privacy is creator-only in this slice, in addition to current matter/source authority.

## Required acceptance evidence

Exercise a real two-turn execution through the owned synthetic HTTPS peer: the second request must
contain the actual first question/result and retained literal evidence, and its citations must
resolve after reload. Include a pronoun-only follow-up, fresh-source extension, Unicode ranges,
failed/cancelled exclusions, unknown blocking, stale previews, exact operation replay, and
revocation of an uncited ancestor. Verify legacy routes and note origins cannot bypass the stronger
dependency union. Synthetic peers prove mechanics, not model quality, UK/Ireland legal usefulness or
prompt injection resistance. No benchmark fixture or third-party model response is incorporated as
client data or shipped legal content.

See [ADR 0066](../decisions/0066-matter-conversations.md) for implementation boundaries.
