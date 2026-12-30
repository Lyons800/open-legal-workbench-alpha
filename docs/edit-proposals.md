# Source-bound edit proposals

Inside a saved review, choose **Propose edit** on a finding. The **Edit proposals** tab also lists
all proposals in that review. Choose one of the finding's saved passages, compare the original
quotation with replacement text, supply a rationale and save. Empty replacement text proposes
removing that exact passage. It does not delete source text.

A proposal freezes the finding, original document version/hash, extraction version/hash and one
existing evidence span, including its half-open UTF-8 byte interval and quote hash. Repeated
quotations remain distinct occurrences. **Exact source binding** exposes these identities. The
workspace does not relocate a proposal to similar text or treat extraction offsets as DOCX editing
coordinates.

Each revision appends an attributed replacement and rationale. **Proposal version** and **Proposal
history** expose retained text and decisions. Accept, Reject and Reopen apply only to the current
proposal version; earlier versions are read-only. A revised proposal begins unreviewed. Acceptance
records a human decision about that version: it does not change a DOCX, produce tracked changes,
approve an artifact or establish legal correctness. There is no Apply or Export redline action.

## Conflicts and recovery

On the current proposal version, **Inspect DOCX target** checks the saved passage against the exact
original DOCX and reproduced extraction. A resolved result names the main-document paragraph; **DOCX
target details** exposes precise paths, hashes and byte ranges. Identical paragraphs remain distinct
occurrences. Unsupported structures, generated separators, protected documents and unsupported
replacement profiles receive an explanation. Plain-text sources have no DOCX target. This check
changes no document and grants no editing or artifact authority. It is deliberately limited to
ordinary single-run main-body paragraphs; see
[ADR 0037](decisions/0037-proposal-docx-target-inspection.md).

All proposal commands share the review's revision check with findings and assessment promotion. A
conflict keeps the authored draft and reloads current authority/history before another save. A
revision draft also retains the content version on which it began: a refresh revealing a newer
proposal cannot silently make that version its base. Inspect the current version before starting a
new revision. Decision notes do not carry into a newly observed content version.

If a request's outcome is unknown, **Retry saved request** submits the same operation UUID and exact
arguments. A committed request returns its original receipt and a freshly authorized workspace; it
does not duplicate history or outbox events. While reconciliation is pending, another proposal write
cannot replace those saved arguments. A definitive conflict permits a new command after refresh.
Reloading or leaving the matter discards unsaved drafts and locally retained request arguments;
inspect saved history before repeating uncertain work.

Switching sections within the same matter retains unsubmitted form values. Reentry, focus and
visibility checks reauthorize before showing cached work. Losing access to any input, including an
uncited amendment, removes the whole review, proposals and drafts. Switching accounts discards
prior-account form values even when both accounts can read the same review. These checks are
observations, not continuous revocation notifications or recall of downloaded copies.

## Bounded implementation

The additive API uses separate proposal workspace and mutation responses; existing review detail
responses are unchanged. Migration 9 adds immutable proposal, version, decision and scoped-operation
records. Each write commits its review revision, receipt and content-free outbox event atomically.
An operation UUID is scoped to case and principal; reusing it with changed arguments conflicts.

Limits per review are 100 proposals, 500 replacement versions, 1,000 decisions and a 1 MiB aggregate
canonical JSON budget for proposal headers, versions and decisions. Replacement text is bounded to
12,000 characters and 48,000 UTF-8 bytes; rationale to 4,000 characters and decision note to 2,000.
Exact authored text is preserved; unpaired surrogates and U+0000 are refused. History budget refusal
is atomic, and an existing receipt remains reconcilable at the limit.

This is a manual proposal workflow on existing saved evidence. General document editing, model
proposal generation, assignments, multi-user live editing and reviewed document delivery remain
separate milestones. See [ADR 0027](decisions/0027-source-bound-edit-proposals.md), the
[primary-source research](research/source-bound-proposals.md) and
[document-engine gates](plans/document-editing-gates.md).
