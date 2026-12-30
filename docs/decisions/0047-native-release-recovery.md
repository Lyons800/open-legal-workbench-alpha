# ADR 0047: Native release assembly and recovery rehearsal

Status: accepted for implementation, 31 October 2026. Verification belongs to the delivery record.
This decision does not establish a supported confidential installation or a previous supported
release.

## Context

Product draft #37 at `8050fdd8f3c47f52104a48d39cd8f7d6f322b136` owns schema 13. The separate
self-host prerequisite stack ends at draft #24, `7278c7f7533aa47b3f46663dcbd317ea1cfcede0`, with
schema 8. Packaging either branch without reconciling current migrations, grants and all parser
consumers would misrepresent the installation boundary. The newer API inspects DOCX proposal targets
and independently extracts candidate text; ingestion-only isolation does not protect those paths.

This development host provides working unprivileged Linux namespaces, Bubblewrap, Python and
PostgreSQL, but no container engine or UID/GID mapping utilities. A Compose descriptor alone cannot
establish a working image, nested sandbox or recovery path. The next measurable artifact is a native
Linux x86-64 runtime bundle. Container packaging remains a subsequent acceptance boundary.

## Decision and compatibility

Selectively port and adapt the measured prerequisite implementations onto the current product,
preserving all thirteen migration SQL strings and existing product consumers. This is a deliberate
source union, not a merge or release of the older GitHub stack. Relevant historical decisions are
database preflight (historical source at `7278c7f753`), parser isolation (historical source at
`7278c7f753`), composition secrets (historical source at `7278c7f753`) and readiness (historical
source at `7278c7f753`).

Export the complete ordered migration identity manifest from the owned migrator. The explicit
migrator refuses an ahead, renamed, changed or non-prefix ledger; startup never repairs it. Extend
read-only application-role inspection across the complete candidate, task and table policy. Preserve
nonowner runtime sessions, forbidden mutation/administrative privileges and exact required grants.
Native API/worker startup requires compatible schema and authority before accepting work.

The public `/healthz` and `/readyz` paths return fixed process/database status only. Readiness uses
bounded, read-only repeatable-read inspection with an independent pool, shared in-flight probe and
short completion cache. It neither authenticates nor discloses application data. It does not certify
worker freshness, parser availability, identity discovery or whole-installation health.

Keep direct configuration compatibility and add explicit private file-backed secrets at each
composition boundary. Reject competing direct/file values, unsafe leaf files and unowned file inputs
with sanitized diagnostics. Candidate/processor descriptors retain path semantics rather than being
interpreted as secret contents. Migration and identity operators resolve only their distinct
administrator connection input; runtime compositions receive no operator credential. Runtime SQL
authority remains one constrained shared application role, not per-service or per-user SQL
isolation.

### Parser closure

Use the existing measured `linux-bubblewrap-v1` fixed Linux x86-64 policy for extraction and a new
fixed binding-inspection operation. The latter mounts only the owned inspector, its owned extractor
sibling and trusted bootstrap/runtime; its arguments are canonical bounded byte offsets. No caller
selects a command, mount, executable or network destination through HTTP/environment configuration.
Preserve namespaces, seccomp, hard resource limits, sanitized protocol validation, wall/output
limits, process-group termination/reaping and closure of ambient inherited descriptors.

Ingestion, proposal target inspection and candidate-text comparison select the isolated factories.
API startup proves both actual operations against a fixed owned synthetic DOCX before opening its
database pool. The explicit local-development profile retains its existing bounded subprocess; there
is no fallback from failed isolation. Existing output, hash, UTF-8 evidence and refusal semantics
remain unchanged. Optional experimental candidate mutation retains its separate boundary and is not
included in this bundle's executable profile.

### Artifact ownership

Assemble the runtime import closure from explicit API, ingestion and operator entrypoints, the
production dependency closure, browser build/notices and owned Python runtime files. Preserve
runtime-relative layout and contained dependency links. Refuse unresolved or unsupported imports,
escaping links and incomplete/unreviewed distribution rights. Exclude development bootstrap, tests,
synthetic issuers, experiments, private evaluation material, local state and optional worker
executables. Hoist the development principal scalar so importing configuration does not import
database bootstrap code.

An inventory binds source identity/dirty state, runtime and package-manager requirements, complete
migration identities, lockfile/patch identities, dependency notices, file bytes/modes and internal
links. Verification requires the fixed profile files and rejects absent, altered or extra material.
Checksums are integrity evidence under authorized custody, not signatures or proof of
source-to-build provenance. A dirty bundle is development evidence. A clean source build and
exact-head CI must be reported separately; no public artifact publication follows automatically.

The dependency-free launcher verifies the inventory and exact Node version, selects only owned
entrypoints and sets `native-manual-v1` for API/ingestion. That profile requires isolation and
refuses development identity, operator credentials and optional model/candidate
execution/configuration. Useful manual legal work remains independent of a model account or hosted
control plane. Host Python, Bubblewrap, util-linux, PostgreSQL and the kernel remain separately
trusted prerequisites; this inventory is not a complete OS SBOM.

### Recovery and upgrade proof

Use only the existing disposable PostgreSQL controller and fresh generated databases with recorded
creation ownership. Keep its loopback/data-directory guard unchanged. Match server, dump and restore
tools from the selected PostgreSQL 16 or 17 installation. Take custom-format consistent database
archives; preserve object ownership and ACLs. Provision known runtime roles deliberately, because a
per-database dump omits cluster roles. Do not copy unrelated shared-cluster roles or passwords,
overwrite a nonempty target, use restore `--clean`, or terminate other connections.

Verify archive identity before restoring into a fresh target with single-transaction/error-stop
semantics. Compare complete stored-state and privilege fingerprints, exact originals/extractions,
Unicode evidence, human histories, source restrictions, sessions, durable work, receipts and outbox.
Preserve unknown external outcomes and leave external dispatch disabled; recovery cannot prove an
effect did not occur or incorporate post-snapshot revocations without separate reconciliation.

For a genuine schema transition, materialize and execute the exact schema-12 migrator and role
preparation from product commit `4ded49068225cd2ead0d440fc75a9acb59ba5608`. A committed baseline
manifest checks those source bytes and proves migration SQL 1–12 still matches. Populate that
baseline, back it up and execute the current artifact's explicit migrator. A test-only event trigger
fails migration 13 after earlier statements have executed; verify atomic rollback and unchanged
baseline state. Restore the pre-upgrade recovery point into another fresh target and complete the
upgrade there. This is a pinned schema-transition rehearsal, not previous-supported-image upgrade
acceptance, a database-major upgrade or a down-migration promise.

## Alternatives and consequences

Copying all `dist` and `node_modules` material is simpler but includes development/test executables
and obscures rights. A Compose-only delivery would leave this host's runtime and nested sandbox
untested. A new hosted configuration service, workflow cluster or blob server has no current need.
The allowlisted native bundle provides a functioning acceptance consumer while retaining explicit
container, clean-host, TLS, real firm IdP, resource/retention, encrypted backup/key custody,
operational monitoring, signing/provenance and support-policy gates.

Broader DOCX/native Word adoption, legal quality and artifact approval/export retain their existing
gates. Packaging and successful engineering tests do not close them.

## Verification

Require independent actual-diff review; complete quality, PostgreSQL and built/Vite/forwarded
browser checks; real-mechanism isolation/adversarial tests; deterministic artifact/rights/inventory
refusal tests; actual assembled API/worker HTTPS/OIDC/DOCX/restart smoke; and assembled-artifact
restore and failed/successful upgrade proofs. Reports contain counts, identities and measured
fixture durations, not private content, secrets or an invented operational SLA. See the
[bundle guide](../../ops/self-host/bundle.md), [recovery runbook](../../ops/self-host/recovery.md)
and [dated research](../research/self-host-release-2026-10-31.md).
