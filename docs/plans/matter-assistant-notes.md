# Matter assistant and saved notes

Delivery intent: select exact matter document versions, ask a bounded question, inspect literal
citations, explicitly save an editable note and reopen its attributed version history.
[ADR 0061](../decisions/0061-matter-assistant-and-saved-notes.md) owns the boundary;
[primary-source research](../research/matter-assistant-2026-11-03.md) informs the design and its
limits. The topic starts from the verified workspace design head `c05e0a6` and remains a separate
draft PR.

## Parallel ownership

- Backend: new owned domain/application/ports, additive wire schemas, schema 18, durable execution,
  processing-budget composition, notes and focused database/HTTP tests.
- Workspace: incumbent native UI primitives, one Assistant destination, exact source picker,
  request/result/citation inspection, editable notes, exact links and disclosure/draft guards.
- Verification: owned TLS/browser fixtures, new manual and optional-execution scenarios, research,
  independent actual implementation review and actual rendered review.
- Integration: runtime configuration, browser cohort registration, genuine historical upgrade and
  restore proof, actual packaged consumers, documentation, staged review, commits and draft PR.

## Complete observable workflow

1. Open Assistant within an authorized matter. Manual notes are available without a model.
2. Select one through four exact extraction versions. Inspect the current processor declaration and
   request a question only when this subject and source processing are explicitly enabled.
3. Observe saved progress, reload or cancel an eligible request, and reconcile uncertain admission
   with the same command instead of submitting a second request.
4. Inspect the immutable answer and original passage behind each citation. Unassessed, failed,
   cancelled and unknown outcomes retain their separate meaning.
5. Edit a proposed note's title/body and explicitly save it. Preserve the original answer/citations
   and complete source union separately from the human prose.
6. Reopen the note, inspect old versions and save a revision. Reject stale edits and reconcile a
   lost save acknowledgement without duplicating the version.

## Acceptance

Full source restrictions survive every result, source inspection, note version and replay. Revoking
an uncited selected document hides the derived work. Delayed responses cannot repopulate another
matter, selected object or signed-out workspace. Dirty drafts and unresolved operations remain
recoverable without redisclosing forbidden content. Literal Unicode source text remains exact.

Run focused checks, `pnpm check`, the isolated integration suite and complete built-CSP/Vite/
forwarded browser cohorts, with independent installations for retained processing holds. Inspect
source diff, generated schemas and actual responsive captures. Add a pinned original-schema-17
upgrade/failure/recovery proof and preserve notes/execution history through actual native, container
and Compose restart/fresh restore. Record exact-head evidence in the delivery record and PR, with CI
results checked before handoff.

Real provider processing, professional legal evaluation, conversational context, PDF/OCR, external
legal research and document export remain separately scoped capabilities. This slice does not need
an approved pilot firm to complete its synthetic engineering verification.
