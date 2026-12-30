# Matter assistant and saved notes research

Checked 3 November 2026. This is a bounded product and engineering investigation for the next matter
workspace workflow. Public vendor descriptions are product claims, not independent evidence of
quality, security or our feature parity. No authenticated competitor account, provider call, client
document or production system was accessed.

## Product references and access limits

[Harvey's platform presentation](https://www.harvey.ai/platform/agents) describes cited research
memos, transcript analysis and precedent-based drafting as connected legal work. Its directly
accessible [platform update](https://www.harvey.ai/blog/raising-the-bar-with-harvey) describes
explicit file/source mentions, connected Vault/Assistant work and distinct thread/draft panels. The
useful design pattern is visible context beside a revisable work product, with source inspection
within the same task. These pages do not demonstrate immutable extraction identities, the
authorization of uncited inputs or exactly-once provider execution.

[Legora Editor](https://legora.com/product/editor) describes turning Assistant and Tabular Review
analysis into editable documents, keeping underlying citations, and human-controlled refinement. Its
embedded demo is dated 6 November 2025; the page does not provide a page-wide last-updated date.
This supports a connected answer-to-note workflow, without implying that our plain-text notes
implement its collaborative document editor, formatting or Word export.

Harvey's official help route for “Getting Started with Threads” redirected to its Auth0 login when
opened. Search exposed an article on a separate Harvey-branded Vercel host marked last updated 29
October 2026, describing threads, sources and adjacent drafts. That mirror was not independently
authenticated as official documentation, so its contents are not used as normative requirements. The
Legora `/product/assistant` route could not be fetched. No claim about current authenticated UI
behavior, accessibility, latency or exact controls follows from either failure.

## Citation correctness has separate layers

[Magesh et al., submitted 30 May 2024](https://arxiv.org/abs/2405.20362), evaluated the legal
research products available in that study and found that retrieval did not eliminate hallucination.
It is historical evidence about those evaluated products and methods, not a current Harvey/Legora
score or a prediction of this implementation's error rate. Its relevant lesson is to distinguish an
answer's accuracy from the presence of references.

For this repository, mechanically verify document/original hash, extraction identity/text hash,
segment identity and an unambiguous literal quotation, resolved to canonical half-open UTF-8 byte
offsets. Keep those checks separate from whether the passage supports the assertion, whether omitted
text changes its meaning, whether the extraction is faithful, and whether the legal answer is
complete or correct for its jurisdiction. The UI should say that quotations are matched to the
selected extraction, not that an answer is legally verified.

Use synthetic Unicode and repeated-quote cases for engineering tests. Qualified UK/Ireland review of
explicitly permissioned cases, extraction fidelity and provider-specific legal usefulness remain
separate acceptance work. A deterministic fixture cannot provide that evidence.

## Constrain capabilities independently of model behavior

The
[NCSC's prompt-injection analysis](https://www.ncsc.gov.uk/blog-post/prompt-injection-is-not-sql-injection),
published 8 December 2025, explains why model instructions and source content do not form a reliable
security boundary. It recommends deterministic constraints on actions and privileges, rather than
relying on content filtering or a claimed universal injection defense.

Our first assistant therefore has no tools, connector access, network research, code execution or
automatic note writes. Only explicit bounded selected extractions enter the request. Source text and
model output remain untrusted data. Labels and delimiters help explain intent but confer no
authority. Independent validation rejects foreign or ambiguous quotations and malformed output;
human save is a separate authorized command. Notes inherit every selected input's restrictions,
including inputs omitted from the model's citations. Editing prose does not remove that lineage.

## Durable state and browser behavior

[PostgreSQL 17 explicit locking](https://www.postgresql.org/docs/17/explicit-locking.html) describes
transaction-held row locks and consistent lock order. Apply the existing authority locks and fenced
commits to admission, receipt publication, note edits and idempotent replay; a transaction alone is
not proof that external effects occur exactly once.

[React's effect guidance](https://react.dev/learn/synchronizing-with-effects) describes aborting or
ignoring obsolete responses and putting user-triggered mutations in event handlers. Scope and
generation checks must bind the authenticated principal, matter, run/note and exact command.
Aborting a browser request does not undo a committed server command. Keep an uncertain command's
operation identity and body for deliberate same-command reconciliation. A late reply must not
replace a newer selection, resurrect revoked content or overwrite a dirty note draft.

[W3C's checkbox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/) documents labelled
checked state and Space-key activation. Prefer native labelled source checkboxes. Continue the
existing responsive list/inspector pattern, visible keyboard focus and source typography; preserve
an explicit way back to the list on narrow screens.

## Delivery recommendations

1. Freeze one explicit question and one to four complete exact extractions, at most 65,536 UTF-8
   bytes in total. Refuse excess context rather than silently truncating or retrieving an
   undocumented subset. Do not implicitly include previous answers, notes or every matter document.
2. Reuse the optional separate model worker and its public transport, fencing, accounting and
   response-receipt primitives. Keep assistant records separate from review-case/table subjects; no
   hidden table or synthetic review case. Preserve default-off processing and manual notes.
3. Present immutable request/result history beside exact sources, followed by a deliberate editable
   note draft. Save result identity, content digest and the complete input manifest as origin; later
   note versions retain that origin and restrictions. Saving is not artifact approval.
4. Test the actual store, HTTP, worker and built-CSP/Vite/forwarded browser boundaries. The owned
   loopback protocol peer is synthetic and private to the isolated browser controller; no test
   control belongs in product configuration or transports.

The implementation bounds, schema composition and UI names are repository decisions. The cited
sources inform those decisions; they do not certify them.

## Verification matrix

| Boundary               | Observable regression                                                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Exact source selection | Same filenames remain distinguishable by immutable identity; Unicode citations resolve to exact UTF-8 text; ambiguous/foreign quotations never publish a usable result. |
| Explicit processing    | Processor declaration precedes dispatch; reading does not authorize processing; disabled execution leaves manual notes usable.                                          |
| Durable execution      | Held progress survives reload; cancellation cannot publish a late result; lost admission acknowledgement replays one command with one owned dispatch.                   |
| Human save             | An answer never creates a note automatically; edited text and exact origin survive reload; lost save acknowledgement creates one version after replay.                  |
| Complete restrictions  | Revoke an uncited selected input: result, note, note history and citation reads disappear; editing cannot strip that dependency.                                        |
| Stale browser work     | Delayed run/result/note reads cannot populate a different matter or selected resource; an invalid response cannot replace authorized state.                             |
| Concurrent work        | Conflicting note revisions refuse overwrite; background refresh and failed saves preserve dirty authorized drafts.                                                      |
| Interaction            | Keyboard source selection/citation inspection, 1440/1050/768/390 layouts, narrow inspector return focus, no document overflow and no CSP/runtime errors.                |

Record actual test counts and immutable source/artifact checkpoints in the delivery record after
execution. Native Word, real firm identity/TLS, independent administration and live-model usefulness
retain their existing gates.
