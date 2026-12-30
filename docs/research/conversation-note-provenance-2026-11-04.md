# Conversation answers as editable matter work

Primary sources checked 4 November 2026. This checkpoint informs product and provenance boundaries;
it does not establish legal accuracy, source sufficiency or competitor equivalence.

## What the sources establish

The [W3C PROV data model](https://www.w3.org/TR/prov-dm/) distinguishes derivation, revision and
quotation. A new artifact may derive from an existing artifact, while a revision identifies another
version and a quotation records copied material. Its [primer](https://www.w3.org/TR/prov-primer/)
also distinguishes responsibility for an original artifact from responsibility for editing it. These
concepts support retaining the model result and the human-authored note as separate records. They do
not prescribe our access-control policy, prove that a quotation supports a legal proposition, or
mean this application implements the PROV interchange standard.

[Clio's conversation-results guide](https://help.clio.com/hc/en-us/articles/48793209219995-Save-and-Manage-Conversation-Results-in-Clio-Work)
documents a per-response action that saves a new file to a matter, separately from downloading an
entire conversation. This supports an explicit action on one answer rather than implicitly adopting
the entire thread. Clio's guide does not specify our immutable source/version or revocation
behavior.

[Legora's Editor product page](https://legora.com/product/editor) describes turning Assistant and
review outputs into documents that can be refined, with citations to underlying material. Harvey's
[Assistant release notes](https://eu.help.harvey.ai/release-notes/category/assistant) describe
lightweight Notepad drafts and saving drafts to Vault in the July 2026 entry. These are vendor
descriptions of product behavior, not independent evidence of legal quality or an exact
access-control specification. Harvey's main help article redirected to authentication during this
research; no authenticated workspace was inspected.

## Engineering decisions inferred for this platform

Offer **Save as note** on an answered conversation turn. The user reviews an editable title and body
and explicitly creates a matter note. This operation saves work locally; it must not send a model
request, export a document, share the private conversation or imply artifact approval.

Retain the exact answered result, its content digest, question, original answer and canonical
citations as immutable origin. Also freeze the complete current conversation source union at the
explicit save revision/head, including uncited inputs and failed/cancelled attempts admitted after
the selected answer. This whole-thread save policy is deliberately conservative; it does not claim
that later attempts influenced the earlier answer. A citation subset cannot erase retained source
restrictions. Subsequent turns after that save must not silently change the saved origin or expand
its source dependencies.

Keep editable human prose separate from the original answer and its citations. Revising prose does
not revalidate it against the original citations. Attribute each immutable note version to its human
author, compare the expected version, preserve exact operation receipts, and refuse conflicting
reuse of an operation identity. A lost acknowledgement must replay the same save, not create another
note.

Reauthorize the complete frozen source union for save, replay, listing, reads, revisions and source
inspection. Independently resolve citations against the genuine original/extraction version and
half-open UTF-8 byte coordinates. An authorized matter colleague may inspect the explicitly saved
note only when they hold the complete source authority; that access does not grant access to the
creator-private conversation or its other questions and answers.

No new provider, hosted service, dependency, embedding index or agent framework is needed. Preserve
legacy note contracts and guards; introduce an additive origin contract rather than weakening the
old four-source note boundary or copying a conversation result into a legacy origin shape.

## Acceptance evidence required

Use synthetic fixtures to save an inherited-citation answer, edit its prose, replay exact receipts,
reload the note and inspect its exact original source. Cover Unicode boundaries, stale and changed
digests, cross-matter IDs, a permitted cited source plus a revoked uncited ancestor, authorized
colleague note access without thread access, later-than-answer scope and post-save independence and
lost acknowledgements. Require constrained-role PostgreSQL, authenticated HTTP, browser
CSP/Vite/forwarded paths and genuine schema-22 to schema-23 upgrade plus fresh restore. These checks
establish mechanical behavior only; qualified UK/Ireland legal usefulness and firm acceptance remain
separate work.
