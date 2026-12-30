# Source-bound proposals

Research checked 28 October 2026. This note informs the first manual proposal workflow; it does not
establish a document editor, tracked-change export or legal approval process.

## References and design consequences

The [W3C Web Annotation Data Model, §§4.2.4–4.2.6 and 4.3](https://www.w3.org/TR/annotation-model/)
distinguishes exact-quotation selectors, normalized character positions and byte positions. It warns
that positional selection is brittle when the representation changes and recommends recording
representation state. An exact quotation can occur more than once. Our implementation keeps the
existing half-open UTF-8 byte `SourceSpan`, quote digest and immutable extraction identity. These
are local contracts, not a claim of W3C character-position interoperability. A later adapter must
translate units explicitly. Neither a matching quotation nor a nearby clause authorizes retargeting.

Microsoft's
[Word.Revision API](https://learn.microsoft.com/en-us/javascript/api/word/word.revision?view=word-js-preview)
describes an existing tracked change: accepting it incorporates the change into the document,
whereas rejecting it preserves the original text. That host capability is a different operation from
accepting an immutable proposal in this workspace. This slice records a decision against one exact
proposal version; it does not modify the original, create Word revisions or approve a generated
document. Host support and requirement sets require separate validation before a Word adapter is
adopted.

## Implementation boundary

Bind a proposal to its review, finding and one existing cited span. Keep the target fixed across
replacement versions and preserve each attributed replacement and rationale. Record decisions
against an exact version and preserve history when a proposal is reopened. Shared review revision
checks reject concurrent changes; a preserved draft can be resubmitted only after an authoritative
refresh. An operation UUID identifies the same immutable command when a successful response is lost.
Reusing it with different arguments must fail rather than overwrite the first command.

Reauthorize the entire review lineage, including uncited input documents, on reads and writes.
Proposal text and retained form values inherit that restriction. A newer authorized read or an
access denial must fence older responses, including responses arriving while the section is hidden
or after the authenticated subject changes.

## Browser acceptance

Use owned synthetic text, the real PostgreSQL store and the isolated browser controller. Verify
persisted create/reload, replacement versions, exact-version decisions and reopening; Unicode byte
targets and repeated quotation identity; concurrent conflicts with preserved drafts; an unknown
network outcome retried without duplication; hidden-section completion; and complete eviction of
restricted text and form values after uncited-source revocation or an account switch. Delay or drop
real upstream responses rather than fabricating successful transport bodies. Exercise built CSP and
Vite paths with retries disabled. Captures of the actual workflow supplement behavioral checks; they
do not establish DOCX fidelity or legal quality.
