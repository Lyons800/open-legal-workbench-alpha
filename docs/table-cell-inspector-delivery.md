# Cell assistance inspector and human-save delivery

This continuation starts from merged main `6b9b4d78416e4b48b0e38be8a2d3d2360d4b6437` (PR #49).
[ADR 0059](decisions/0059-table-assistance-human-save.md) records the boundary, and the
[workflow guide](table-assistance.md) describes the implemented browser and API.

## Implemented outcome

Inside an existing table cell, deliberately inspect a processor declaration and exact question,
criteria instructions and source. Request one suggestion, inspect durable progress/history, cancel
eligible work and highlight its literal citations in the exact source reader. Typed false, date and
declared choices remain distinct. An unassessed result remains a limitation, not an automatic
not-found answer.

The separate reviewed-answer form accepts a corrected value and a human rationale. Explicit save
binds the immutable result ID/content digest and its original cell revision. The existing table
owner atomically records an ordinary human answer, history, operation receipt and outbox, alongside
immutable reviewer/result provenance. It records no review decision or artifact approval. Saved
citations retain the complete owning table source restrictions in generic evidence reads and cannot
be copied into weaker workflows. Related manual-table hardening preserves the original review source
union for pre-existing assessment-derived cell/history references and refuses new laundering.

Exact command retention and read/command scope fencing cover uncertain acknowledgements, retries,
current source revocation and late replies. Committed enqueue reconciliation remains available when
the original processor has disappeared; new requests still require current processing authority.
Cancellation unavailable to another reviewer rechecks their reading access. No provider key, live
network inference, hosted service or automatic retry is introduced.

## Recovery and compatibility

Migration 16 is additive; old migrations and 149 schema files remain unchanged. Four new contracts
describe human-save input, mutation, attribution and history. Historical recovery uses bounded,
hash-pinned original fixture/runtime closures instead of running current queries against old
schemas. Preserve genuine schema-12 → 13, 13 → 14 and 14 → 15 proofs; add a populated original
schema-15 → 16 transition and encrypted fresh restore of ordinary answers, saved spans, immutable
provenance, operation replay and original execution journals. Actual Docker/Compose acceptance is
owned by container-enabled CI.

## Verification record

Main's exact base is green in both Checks (historical run 41441692120) and Container release proof
(historical run 41441691774). These base results do not establish continuation acceptance. Local
`pnpm check` passes: 276 server/contract unit tests, 159 tooling tests, 71 browser-model unit tests
and 28 parser tests. `pnpm test:integration` passes all 350 PostgreSQL/HTTP tests, including seven
recovery paths and the new exact human-save, revocation, rollback and enqueue-reconciliation
coverage. Separate focused checks pass 21 packaging JavaScript tests, 56 administrator Python tests
and 19 package Python tests. All 149 previous wire-schema files and 15 migrations remain
byte-identical.

Independent actual-diff review covered domain/contracts, migration/roles, table/evidence authority,
HTTP, browser state and validators, private synthetic controls, historical fixture loading and
packaging. Rendered desktop/tablet/phone review found a tablet source-pane issue, corrected by
keeping the reader alongside the form wherever the layout is paired. One mechanical detector pass
reported zero primary findings and 25 advisory typography entries; this is not a claim of zero
advisories.

Local browser cohorts pass 365 checks across built CSP, Vite and forwarded localhost: 267 manual
workspace checks, 54 assistance checks and 44 candidate checks. The final inline-refresh hardening
was reverified with the complete affected assistance/candidate cohorts; exact-head CI reruns the
complete browser command. Fresh per-surface installations preserve unknown submission holds without
exhausting later synthetic accounts; no budget, retry or timeout was relaxed.

Clean committed native assembly, its smoke/restore reports and actual container/Compose acceptance
are post-commit checks recorded against the exact PR head. This source checkpoint does not declare
those artifact checks passed in advance; the PR's current validation record is authoritative.

Synthetic fixtures establish engineering behavior, not real-model answer quality. Native Word,
qualified UK/Ireland usefulness, actual firm identity/TLS and independent administrator custody
remain separate gates. Bounded explicitly selected-cell batches are the next product slice after
this complete single-cell path passes.
