# Durable single-cell assistance delivery

Historical backend checkpoint, merged as PR #49. The
[browser inspection and human-save continuation](table-cell-inspector-delivery.md) records the next
slice; statements below describe the original backend's scope.

This backend continuation starts from `main` at `edb4714b11308d409680b5392e907daaeb8b1908`. The
exact committed topic head and its PR checks own acceptance.
[ADR 0058](decisions/0058-durable-table-cell-assistance.md) defines the boundary;
[the API guide](table-assistance.md) describes configuration and use.

## Implemented boundary

An explicit optional request freezes one selected cell, its revision, the complete table and
criteria lineage, exact row document/extraction identities, processor configuration and prepared
context. A separate credential-bearing worker uses the existing bounded HTTPS transport and durable
receipt mechanism. Cancellation, leases, fences, idempotent operation identities, current source and
processing authority, shared budget holds and unknown dispatch remain distinct persisted facts.

Suggestions retain typed values, explanation, limitations, extraction warnings and result-scoped
UTF-8 citations. The store independently decodes captured bytes and resolves exact quotations before
publishing an immutable result. Generic evidence paths do not expose these machine citations.
Existing review-case assessments and manual table answers keep their original meaning.

There is no assistance UI, human-save composition, automatic cell overwrite, bulk execution or legal
quality acceptance in this change. Real provider transmission, credentials and spend are not
exercised by the engineering fixtures.

## Upgrade and recovery boundary

Migration 15 is additive; earlier migration bytes are unchanged. Native recovery retains both
historical schema-12 → 13 and schema-13 → 14 proofs and adds a populated schema-14 → 15 transition.
The immutable schema-14 baseline separately binds migration/role/preflight source and the original
review-repository closure used to author old assessment histories. Injected mid-migration failure
must leave old data and ledger unchanged. A fresh recovery target then receives the checked forward
migration and a later fresh restore must retain old work and new assistance journals/results,
including queued, cancelled and unknown runs, outstanding holds and known response metadata.

The Compose consumer builds and installs the original schema-14 package at the baseline commit using
its original tools, preserves its package/journal, and invokes the current adapter for the adjacent
transition. New assistance fixtures call the actual image's repository, planner and decoder under
the application role. The test controller's bounded attributed processing-policy SQL is synthetic
setup, not administrator policy-configuration acceptance. Receipt fixtures make no inference call.
The manual release profile still excludes model-worker execution and rejects the new execution flag.

Native and Compose reports must retain exact source, artifact, ledger and archive bindings. Their
synthetic startup/restart/restore checks do not establish independent firm operation, real IdP/TLS,
off-host recovery custody, signing/support, native Word fidelity or permission to use confidential
data.

## Verification record

Local source verification passed: `pnpm check` (271 server/contract unit tests, 157 tooling tests,
64 web unit tests and 28 parser tests), and `pnpm test:integration` (335 PostgreSQL/HTTP tests,
including all historical and new migration/restore checks). The nine new generated schemas leave all
140 previous schema files byte-identical. Independent actual-diff review covered contracts, domain,
persistence, migration, adapters, worker composition, HTTP, packaging and recovery.

The complete built-CSP/Vite/forwarded browser suite and actual assembled native smoke/recovery are
required alongside container/Compose upgrade and encrypted restore. Their final exact-head evidence
belongs to the draft PR's validation record and CI checks, which can be updated without changing the
artifact's source identity. No pending gate is recorded as a pass in this source checkpoint.

Main was separately checked at `edb4714b11308d409680b5392e907daaeb8b1908`: all 11 jobs succeeded
across Checks (historical run 41388278787) and Container release proof (historical run 41388278783).
Those base results do not substitute for topic-head checks.

Focused packaging checks passed locally: 23 Node tests, 19 Python package tests, 53 Python
administrator tests and 18 Python acceptance-protocol tests. Independent actual-diff review covered
the packaging changes and historical-loader correction. Those checks alone do not establish the
complete feature or artifact acceptance. Final counts and exact-head CI references belong in the PR
and the completed handoff record.
