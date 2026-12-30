# Native runtime assembly and recovery delivery

Implementation began 31 October 2026 on `feat/self-host-release-assembly`, based exactly on draft
#37 at `8050fdd8f3c47f52104a48d39cd8f7d6f322b136`. This is a stacked native artifact checkpoint, not
a merged supported release, container installation or remote deployment. Implementation and delivery
documentation are separate commits. Implementation commit:
`16eb596265403de06cac3b048ec53194ab8c176b`. Focused or failed runs are excluded from the complete
acceptance results below.

## Delivered boundary

[ADR 0047](decisions/0047-native-release-recovery.md) defines a deliberate source union of the older
schema-8 self-host prerequisite stack with the current schema-13 product. All thirteen migration SQL
strings and the existing 120 wire schemas remain unchanged. The complete migration manifest and
required/forbidden role policy include candidate, task and table state. Startup does not migrate,
provision or seed. Native API/ingestion startup requires a compatible database, safe role and actual
fixed parser operations before accepting work.

The explicit Linux parser profile now covers ingestion, proposal target inspection and candidate
text comparison. It retains fixed namespaces, seccomp, resource/output/wall limits, descriptor
closure and process-group cleanup. The binding operation adds only its fixed owned extractor sibling
and validated byte arguments. Development remains an explicit bounded subprocess; failed isolation
never selects it automatically. Public health/readiness disclose fixed process/database status only,
not whole-installation readiness.

Private file-backed composition secrets retain service scope and sanitized errors. Processor and
candidate descriptors remain paths. Administrator inputs are separate explicit operator
configuration, never API/worker credentials. API and ingestion deliberately share one constrained
application SQL role; separate private input files do not invent separate SQL principals.

The native bundle contains allowlisted executable/dependency closures, compiled browser assets and
notices, owned Python files and runtime-relative paths. Its verifier checks mandatory profile files,
full bytes/modes, internal links and the exact inventory. The launcher verifies before selecting a
fixed executable. The manual profile refuses developer identity, operator credentials and optional
model/candidate execution. Original code remains Apache-2.0; no dependency or hosted service is
added. Exact version/hash-bound MIT README notices preserve the rights of the two existing packages
without standalone licence files. This is a runtime inventory, not an OS SBOM, signature or
source-build provenance guarantee. See the [bundle guide](../ops/self-host/bundle.md).

## Verification checkpoint

The complete local run finished on 31 October 2026:

| Check                   | Measured result                                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`            | Formatting, lint, strict builds, dependency boundaries, 120 schema checks; 408 tests: 236 Node, 98 scripts, 47 browser-unit and 27 Python      |
| `pnpm test:integration` | 251 passed; no failures, cancellations or skips                                                                                                |
| `pnpm test:browser`     | 234 passed: 175 manual, 15 assessments and 44 candidates; no unexpected, skipped or flaky results; retries remain zero                         |
| Fresh assembly          | 1,834 inventoried entries, 25 production packages, 13 migration identities                                                                     |
| Public bundled smoke    | Passed all 11 checks, including HTTPS OIDC, built CSP, isolated DOCX ingestion, exact original hashes and saved state after API/worker restart |
| Public bundled recovery | All 4 results passed, including populated restore, negative restore checks and failed/successful schema-12 → 13 upgrade                        |

Local toolchain: Debian 13.7 x86-64, Node 24.22.1, pnpm 10.20.0, Python 3.13.5, PostgreSQL 17.11,
Bubblewrap 0.12.0 and util-linux 2.41.5. PostgreSQL 16 is a separate CI toolchain, not a second
locally measured version.

This pre-commit artifact is explicitly dirty at base `8050fdd8f3c47f52104a48d39cd8f7d6f322b136`. Its
manifest SHA-256 is `41f10628d42d9ab05ef2b1cd4d6715f6558e45f392c39dfbb0fdad75acbcea95`; both smoke
and recovery bind that identity. The complete tracked source diff in that manifest is
`929a71afacfcc4c5c5a35f2b79b0b07c73d57f25af3ea5a396d3a562a90da9e8`. The populated current-schema
archive measured 331,441 bytes; exact archive/row/privilege identities and fixture durations are in
the private generated recovery report. These are small synthetic measurements, not recovery SLAs.
Clean-commit artifact verification and final-head remote CI are reported with the PR separately;
they are not inferred from this dirty artifact or from prior branch checks.

The independently reviewed implementation diff had SHA-256
`9ef9f11f25067e3ef7cf30a4fb4924f915bf9af6d2cfd8a0d63f5cad7666dd34`, covering 59 files. Review
included runtime authority and configuration, every parser consumer, dependency/rights and inventory
closure, the public smoke controller, populated recovery fixtures, failure cleanup and exact-head
CI. No actionable findings remained. Final execution results and clean-head remote CI are separate
acceptance evidence; review alone does not establish them.

## Actual artifact workflows

The public smoke verifies the bundle before creating a new owned cluster and target. It launches the
actual assembled migration, identity, preflight, parser, API and ingestion executables. A synthetic
HTTPS OIDC provider and TLS proxy exercise the built browser under its real CSP. Through the UI, it
creates a matter, ingests an actual owned DOCX, saves exact evidence and a review, creates a
review-bound task, saves criteria and a table answer/decision, then restarts API and worker against
the retained target. Original HTTP byte hashes, exact source/table/review/task identities, history
and the authenticated session remain consistent. No in-process test API or development login
substitutes for the packaged composition.

Recovery uses the artifact's actual migration, role preparation and preflight. The populated fixture
contains original/extraction bytes and Unicode evidence, review decisions and proposal history,
tasks/receipts, locked and reviewed table cells, fidelity reviews, unapproved candidate bytes and
frozen observations, validated assessment evidence/publication/promotion, active/revoked sessions,
pending/cancelled ingestion, unknown model outcomes, synthetic response receipts and outbox state.
Nonzero assertions prevent empty-history coverage claims. Synthetic candidate validation/model
receipts establish storage and recovery behavior, not engine output, provider controls or legal
quality.

Archives restore into fresh owned targets with matching PostgreSQL tools, preserved ownership/ACLs
and full state/privilege fingerprints. Corruption, occupied targets, ledger drift/gaps and unsafe
grants refuse. Exact schema-12 source from product commit `4ded49068225cd2ead0d440fc75a9acb59ba5608`
is executed as the transition baseline. Its historical role lacks ledger read permission: the
fixture explicitly verifies that refusal, grants only the ledger read as an operator step, then
proves the schema mismatch. An event trigger fails migration 13 mid-transaction; the baseline
remains intact. Fresh recovery from its backup then upgrades successfully. There is no previous
supported release image, down-migration or database-major upgrade claim. See the
[runbook](../ops/self-host/recovery.md).

Earlier incomplete runs identified a missing upload precondition in the smoke and an old ingestion
fixture that omitted the now-required parser profile. The smoke waits for the enabled upload
control; the worker fixture explicitly selects isolation and checks terminal sandbox failure.
Failed/debug runs are excluded from acceptance; there are no retries, enlarged action timeouts or
unsandboxed fallbacks. Reports emit only after assertions and owned cleanup succeed. All data is
repository-owned synthetic material. Persistent development/firm databases, external providers and
remote deployments were not used.

## Remaining release gates

The local host has no Docker/Podman engine. OCI/Compose assembly, immutable image/OS inventory and
nested sandbox compatibility remain unverified; no speculative recipe is shipped. Confidential
operation also needs clean-host administration, tested TLS/proxy deployment, actual approved firm
identity, credential rotation, workload/retention policy, operational worker visibility, encrypted
backup/key custody, signing/provenance and support ownership. Matching archive hashes do not replace
authorized custody; a restored database cannot discover post-snapshot revocations or prove an
external effect never happened. Keep external dispatch disabled pending reconciliation.

The retained DOCX matrix remains 12 prepared, 17 source refusals and 36 failed-closed
mutation/reopen cases across 52 originals/65 cases; native macOS Word observations remain unrun.
Artifact approval/export and general document adoption remain blocked. No public artifact
publication, supported installation, security certification or operational SLA follows from this
checkpoint.
