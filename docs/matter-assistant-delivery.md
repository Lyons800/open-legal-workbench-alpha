# Matter assistant and saved notes delivery

This continuation starts from workspace design head `c05e0a6b76c1ad70a9781641e60961b26ec718c2` in
draft PR #52. [ADR 0061](decisions/0061-matter-assistant-and-saved-notes.md) owns the boundary; the
[user/API guide](matter-assistant.md) and
[primary-source research](research/matter-assistant-2026-11-03.md) describe use and limits. The
topic PR records the final source commit, artifact identity and exact-head CI outcomes.

## Delivered workflow

A matter Assistant holds independent questions over one to four explicitly selected, immutable
document/extraction versions. Its durable request ledger supports progress, cancellation and
same-command reconciliation. Independently decoded response receipts yield immutable answers with
literal UTF-8 citations. Source inspection stays in the workspace. Visible filenames require a
complete exact-version match against current authorized metadata; compact version identities
distinguish duplicate filenames, with a stable fallback when metadata is unavailable.

Saving a suggested answer opens an editable note draft and requires explicit human save. Attributed
revisions use compare-and-swap and immutable operation receipts. The original answer, result digest,
citations and complete selected source union remain separate from edited prose across every version.
Uncited selected sources still restrict results, notes, history and replay. Manual source-free notes
work without model configuration. No implicit conversation history or automatic note writes exist.

The existing modular monolith and credential-separated worker remain intact. All three model
subjects share currency, outstanding reservations and concurrency admission. Optional execution is
default-off; the assembled manual release refuses its execution flag. No dependency, hosted runtime,
remote font, model tool, CSP relaxation or browser production test control was added.

## Compatibility and recovery

Schema 18 is additive. Original migrations 1–17 and all 159 existing generated schema files are
byte-identical to the base; 18 new named wire schemas bring the total to 177.

The native recovery suite retains every historical transition and adds the original pinned schema-17
runtime to schema 18. It checks injected migration failure and rollback, unchanged prior rows and
privileges, fresh recovery, note versions/origins, exact sources, response receipts and
queued/cancelled/unknown work. Restoration recomputes actual canonical content digests; negative
corrupt-read projections cannot pass merely by retaining declared digests.

Container and Compose consumers load actual packaged owners under the application role. The Compose
baseline installs the original schema-17 artifact and creates its batch history before upgrade.
Schema-18 notes and question histories are verified after restart and fresh encrypted restore. These
synthetic fixtures do not enable model dispatch or make an inference call.

## Verification record

`pnpm check` passed: formatting, server/browser types, lint, dependency boundaries, generated
contracts, production build, 291 server/contract tests, 161 tooling tests, 89 web tests and 28
parser tests. No quality threshold was disabled or increased.

The complete local browser run passed 423 scenarios: 281 manual, 98 assessment/assistant and 44
candidate scenarios, across twelve independently scoped reports, with zero retries, failures, flaky
results or skips. Following the source-label refinement, all 23 affected built-CSP, Vite and
forwarded assistant scenarios passed again, including identical-filename exact-version assertions.
An additional built run retained all twelve refreshed responsive captures.

The full isolated PostgreSQL/HTTP suite passed 393 tests. It covers complete-source revocation,
uncertain commands, conflicting note revisions, independent response decoding, shared accounting and
genuine upgrade/restore behavior. Focused native recovery passed all nine checks. Release tooling
tests and 107 ordinary Compose Python tests also passed locally; actual container and Compose
execution requires the CI Docker runner.

An independent reviewer inspected the actual implementation, including the coherent single-snapshot
note-history read. A separate release/controller review checked the pinned historical source bytes,
digest verification and separation of test controls. A fresh rendered reviewer opened all twelve
answer/source/note-draft/note captures at 1440, 820 and 390 pixels, requested visible source
identity, then reopened the updated captures and issued a **Ship** verdict with no remaining
material finding.

The inherited design world and token sidecar remain unchanged. The surface brief records actual
layout and interaction rules; independent documentation review signed off. The single scoped design
detector invocation returned `[]`. No shipping raster assets were introduced. Screenshots supplement
workflow tests; they do not establish complete accessibility or legal-quality acceptance.

Clean-source assembled artifact and exact-head CI results belong to the final topic PR. Never
interpret a pending CI job as a pass. The local preview was explicitly migrated without reseeding; a
read-only sign-in → existing matter → Assistant → manual editor check passed at all three widths
without application-data mutation or provider calls.

## Remaining product and operational gates

This slice provides selected-source questions and plain-text notes. Conversational context,
retrieval, external legal research, PDF/OCR, collaborative rich-text editing, integrations and Word
export remain separate milestones. Literal citation location does not certify legal support,
extraction fidelity or UK/Ireland legal correctness. Live-provider acceptance, qualified legal
evaluation, native Word review, independent firm IdP/TLS installation and separate backup custody
retain their existing gates.
