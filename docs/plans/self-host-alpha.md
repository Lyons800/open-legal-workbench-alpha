# Self-host alpha: independent installation and operations

Status: evolving delivery plan, originally 28 October 2026. Native and container proof boundaries
are recorded below; actual verification belongs to their delivery records and exact-commit PRs. The
local-development launcher is not a supported firm installation. No real identity connection,
provider call, deployment or production-data test is authorized by these proofs.

The legal operating system must remain independently operable: the browser, identity, matter and
source policy, evidence, durable work, export and administration cannot require our hosted control
plane. Open source installation should receive the same authorization and recovery semantics as a
managed installation. Keep the existing modular monolith and independently supervised workers;
packaging is an adapter rather than a new domain architecture.

## Compose administration continuation: 1 November 2026

The subsequent [administrator pilot kit](../../ops/self-host/compose/acceptance.md) prepares actual
independent observations, [firm identity/TLS](../../ops/self-host/compose/firm-identity.md), local
revocation and [encrypted custody](../../ops/self-host/compose/custody.md) under ADRs 0051/0052. No
firm environment or independent observations are available yet. Synthetic mechanics and private
collection tooling do not complete S5, off-host durability or confidential-pilot acceptance; the
[delivery boundary](../administrator-acceptance-delivery.md) keeps those outcomes explicit.

[ADR 0050](../decisions/0050-compose-administration.md) adds the
[administrator package](../../ops/self-host/compose/README.md): root-only Python operation without
host Node, verified image/package identities, persistent captured resources and explicit
install/identity/start/stop/backup/restore/upgrade commands. The current upgrade boundary replaces
two distinct verified artifacts with an identical complete schema-13 ledger; the separate native
schema-12 → 13 rehearsal remains accurately named. Both artifacts use current administrator tools
with separate adapter/runtime provenance, not an invented older supported Compose release.

Actual shipped-interface installation, two-image replacement, built-browser workflow and
fresh-volume restore passed the
[recorded synthetic checkpoint](../compose-administration-delivery.md) at
`c773b1897dabf2a84e72d6d06adb5a7de201dd60`; later heads require their own CI. The trusted API
deliberately joins a separate noninternal edge bridge for ordinary OIDC egress and host-loopback
publication behind externally owned TLS. This differs from the internal-only container proof below;
it does not enforce approved outbound destinations. PostgreSQL, ingestion and operators remain
internal and the nested parser keeps its no-network boundary. Independent administrator acceptance,
actual firm IdP/TLS, encrypted backup/key custody, workload/support and confidential-pilot gates
remain open.

## Previous container continuation: 1 November 2026

[ADR 0048](../decisions/0048-container-clean-runner.md) packages the verified native runtime into a
pinned minimal image, introduces a separate fixed container parser profile and transfers the actual
built image to another fresh VM for acceptance. That VM must run actual API/worker/operator and
PostgreSQL containers, adversarial parser checks and the built browser, then retain exact state over
restart and restore into a different fresh volume. Existing native PostgreSQL ownership guards stay
unchanged. See the [guide](../../ops/self-host/container/README.md) and
[delivery record](../container-release-delivery.md) for execution evidence and explicit limits.

Actual Docker verification exposed a protected proc-mount failure after successful migration and
identity operations. [ADR 0049](../decisions/0049-procless-container-parser.md) specifies the
container-only proc-less launcher, pinned compiler provenance and parent-side kernel attestation.
Final-head image acceptance remains required; no host protection is relaxed to obtain a pass.

This advances bounded S2 image/recovery proof; it does not establish a Compose installer, arbitrary
clean hosts, real firm IdP, encrypted-key recovery, signing or S5 confidential-pilot acceptance. The
original native checkpoint and historical planning evidence below retain their measured scope.

## Native release continuation: 31 October 2026

The schema-13 continuation follows [ADR 0047](../decisions/0047-native-release-recovery.md):
selectively adapt complete schema/privilege preflight, secrets, readiness and parser isolation from
historical readiness head `7278c7f7533aa47b3f46663dcbd317ea1cfcede0` onto product head
`8050fdd8f3c47f52104a48d39cd8f7d6f322b136`. It closes ingestion, proposal-inspection and
candidate-comparison parser consumers and adds an allowlisted native runtime bundle plus actual
artifact startup/restart and restore/upgrade consumers. See the
[bundle guide](../../ops/self-host/bundle.md) and
[recovery runbook](../../ops/self-host/recovery.md). The
[delivery checkpoint](../native-release-delivery.md) records complete local quality, integration,
browser, fresh artifact startup/restart and populated restore/upgrade acceptance; earlier ledgers
below retain their original scope.

This host has no container runtime. The native bundle is an interim measured artifact format, not
OCI/Compose completion or supported confidential installation. S2's image boundary was open at that
checkpoint; the container continuation above supplies its separate acceptance consumer. S5 remains
open. The historical schema-12 source is a pinned transition baseline, not a previous supported
release image. No real database, provider account, firm IdP or deployment is part of this rehearsal.

## Historical planning evidence and gaps (28 October)

The repository audit read the product and architecture, deployment/threat model, identity and worker
operator guides, configurations, executable compositions, migrations, extraction adapter, dependency
licence decision and CI workflow. Current behavior is backed by the existing test suites, whose
latest delivery evidence belongs to their feature PRs; this planning audit ran no tests.

| Area           | Present implementation                                                                                                       | Required before a supported confidential pilot                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Web/API        | Built static browser served by the Node API; canonical HTTPS origin and strict CSP                                           | Versioned image, tested TLS/proxy recipe, readiness, graceful drain and independent setup instructions                             |
| Identity       | OIDC authorization code/PKCE, persisted opaque sessions, exact issuer/subject operator mappings                              | Real approved firm IdP compatibility, certificate rotation, operator recovery, documented membership/source administration         |
| Database       | PostgreSQL 16 minimum, explicit checksum-checked migrations, constrained nonowner application role                           | Pinned supported release matrix, TLS/auth configuration, compatibility check, backup/restore and upgrade evidence                  |
| Originals      | Immutable bytes and extraction identities in PostgreSQL; web intake at most 5 MiB per original                               | Capacity and retention limits; tested restore; a later local/S3 adapter only when justified                                        |
| Ingestion      | Separate durable worker, leases/heartbeats/fences, restart/revocation tests                                                  | Runtime packaging, operational status, stronger parser isolation, workload sizing and queue limits                                 |
| Parser         | Linux Python subprocess, bounded archive/XML/input/output/time/resource use, sanitized subprocess environment                | OS boundary separating parser from worker secrets, database network and unrelated files                                            |
| Assessments    | Disabled by default; explicit customer-controlled HTTPS profile, separate credential-bearing worker, default-deny permission | Separately accepted account/processor profile, restricted egress, operator evidence and operational recovery                       |
| Model locality | No approved local-model adapter/profile in the current configuration                                                         | A distinct adapter, capability tests, hardware envelope and no external fallback before claiming local AI                          |
| Distribution   | Apache-2.0 original code, pinned direct packages and lockfile, browser third-party notices                                   | Actual image/server/OS component inventory, SBOM, notices, provenance, signing and security/version policy                         |
| Operations     | Bounded DB pools and safe generic error messages; CI owns disposable databases                                               | Health/readiness, worker freshness/queue-age signals, disk/DB capacity, upgrade/restore runbooks and clean-host administrator test |

The standalone extractor accepts up to 8 MiB for existing offline experiments; that does not
increase the 5 MiB web intake/storage limit. Preserve both meanings until an explicit compatibility
and capacity decision changes them. PostgreSQL application-role credentials remain trusted internal
credentials: this is not per-user SQL isolation or implemented row-level security.

## First supported shape

Target one firm on one documented Linux x86-64 host first. Choose one tested distribution and
minimum resource envelope from measured fixture workload; do not claim arbitrary Linux, ARM,
macOS-hosted containers or Kubernetes support before testing them. Container images plus Compose are
the initial packaging target. A systemd recipe or Kubernetes manifests can follow the same
configuration contracts after a second real deployment need appears.

Keep the installation small:

- An operator-managed TLS reverse proxy serves one canonical HTTPS origin and forwards the exact
  configured Host. Authenticated responses are never cached; spoofed forwarding headers cannot
  select origin or identity. Only this ingress is exposed externally.
- The API serves its compiled browser bundle and calls the owned authorized application operations.
  Its image runs as a nonroot user, with read-only application files, bounded writable temporary
  space, no Docker socket and no migration/identity-admin credential.
- An ingestion worker uses the same release and constrained application SQL role. It owns no IdP or
  model secret. Its parser runner receives only the exact bytes/media type for a claimed document,
  with independent OS restrictions and bounded output.
- PostgreSQL is a private service with a retained volume, authenticated application connections and
  an explicit operator-only migration path. No public database port or trust authentication is a
  release default. A firm-managed compatible PostgreSQL endpoint can replace the bundled service.
- Identity comes from the firm's supported OIDC provider. A packaged synthetic issuer may exist only
  in the isolated acceptance harness. Production never silently falls back to the development login.
- The assessment worker is an opt-in composition. The initial installation remains useful for manual
  review without a model account. Enabling it requires explicit approved processor configuration,
  permissions and a separate credential/egress boundary.

Do not add Redis, a vector service, a hosted configuration server, a blob server or a general
workflow cluster to complete the initial package. Originals currently share the database transaction
boundary, which makes the first consistent recovery proof simpler. Introduce the owned blob port and
a local/S3 implementation only with demonstrated size/workload need and its own copy, verification,
retention, backup and recovery design; no public object URLs or object-key authority.

The parser isolation gate is substantive. A small inherited environment does not prevent a parser
from reaching secrets or files visible to its worker process. A container around the whole worker
also does not separate that parser from worker network and mounts. Evaluate a brokered isolated
parser runner or a supported Linux namespace sandbox with separate user/mount/network/process
boundaries. No privileged container or mounted Docker socket. It must receive no application DB,
OIDC/model secret or unrelated document; tests must attempt access to those resources. Preserve
resource limits and fixed protocol validation in addition to OS isolation. Choose the smallest
maintainable mechanism after a focused proof, rather than claiming that subprocess limits already
satisfy this gate.

## Configuration, secrets and bootstrap

Keep ordinary descriptors separate from secrets and validate both before binding an externally
reachable listener. Canonical origin, bind address, database, OIDC, worker and processing settings
remain platform-owned, documented inputs. Do not derive trust from forwarded headers or a Compose
service name. Startup does not migrate, provision or seed.

The native continuation implements explicitly scoped file-backed secrets at each composition
boundary; see the [operator guide](../identity-and-worker.md). Direct environment values retain
compatibility. Reject simultaneous value/file inputs, unsafe files and unsupported secret names;
descriptor paths remain descriptors. Sanitized errors reveal no values, file content, private paths
or raw exceptions. Grant each service only its own mounted secrets. Compose secret files are
service-scoped bind mounts, not an independent encrypted vault or protection from a privileged host
administrator. Review the actual release recipe against
[Docker's secrets documentation](https://docs.docker.com/compose/how-tos/use-secrets/).

The migration/identity operator is an explicit one-shot service or command with a distinct
credential. It never becomes an API startup hook. The existing migrator creates the constrained role
without a password; a secure installation bootstrap must configure that login deliberately, without
printing it or silently accepting an overprivileged existing role. Keep external issuer/subject
verification and account linkage explicit, retain the atomic operator audit and show no first-run
development identity in the firm profile. A firm-administration UI is separate application work, not
a reason to expose operator database credentials through HTTP.

Document rotation for DB, OIDC and optional model credentials, including effective restart/session
behavior. Store private configuration, certificates, keys and recovery material outside Git and
outside the image. Build-time secrets must not enter layers, image metadata, source maps or browser
assets. Ship example descriptors with inert placeholders only.

## Health, recovery and observable operation

Health distinguishes a running process from a usable installation:

- Liveness answers only whether the composition can respond. It does not disclose a document, firm,
  principal, queue contents, secret or database error.
- Readiness verifies configured dependencies, schema compatibility and required application-role
  privileges, returning a bounded status. Exact migration identities must match a documented
  supported window. An ahead, mismatched or unapplied schema fails closed; no auto-migration.
- Worker status uses a bounded owned heartbeat/status record or supervisor probe, plus queue age and
  terminal error counts. Do not claim the API is end-to-end ready merely because it can query SQL.
  Readiness and queue inspection must not acquire ownership of worker jobs or expose their titles.
- Administrator-only diagnostics expose release/build identity, supported schema/configuration
  fingerprints, counters and resource pressure. Default logs contain categories and opaque
  correlation IDs, never source text, filenames, credentials, provider requests or raw responses.

A Compose dependency graph is useful orchestration, not application recovery: ordinary container
startup does not establish dependency readiness. Explicit health conditions and a successful
operator step may order initial launch, while application code must tolerate dependency interruption
and retain its authorization/fencing behavior. See
[Compose startup ordering](https://docs.docker.com/compose/how-tos/startup-order/).

Test SIGTERM/drain and forced death with queued/running uploads, stale claims, cancellation and
revoked source authority. Losing the parser or database must not publish partial results or cause an
unbounded retry storm. Assessment restart also retains unknown external outcomes for reconciliation;
package supervisors cannot convert them into safe duplicate sends.

## Backup, restore and upgrades

Start with a logical PostgreSQL backup for the bounded single-store alpha. Choose and document the
exact backup/restore tools matching the supported PostgreSQL release. Preserve role definitions,
privilege intent, schema migration identities, original bytes, extraction versions, evidence,
review/fidelity history, sessions, operator audit and durable job/receipt state. The backup manifest
also identifies the application image/digest, private configuration version and required recovery
keys. Store backups encrypted with independently controlled recovery keys and test their access
control. Checksums detect accidental substitution; they do not replace authorized custody.

PostgreSQL documents consistent database snapshots for `pg_dump`, but a per-database dump omits
cluster roles/tablespaces. Restore must deliberately re-establish ownership and privileges rather
than silently restoring everything as the application user. See the supported-version
[PostgreSQL backup and restore documentation](https://www.postgresql.org/docs/17/backup-dump.html).

Restore only into a fresh isolated target in the acceptance harness; never overwrite the developer,
firm or another test database. Re-establish role/certificate/configuration inputs, verify all
migration checksums and run original/evidence hash checks through the application. Seeded revoked
users/sources stay denied after recovery. Disable external processing/connector dispatch on the
restored installation until an operator reconciles pending effects: a backup can predate an external
request or receipt. Recovery does not prove a side effect never happened.

Record measured backup duration, restored size, recovery time and the chosen recovery-point policy;
do not invent an SLA from a small synthetic run. A later separate blob store needs a consistent
inventory/recovery protocol before it can replace this single-store proof.

An upgrade is a pinned image change plus an explicit, reviewed migration, with a recorded recovery
point. Test from the previous supported artifact and a populated synthetic fixture. Verify old
originals/evidence, review decisions, job recovery and source restrictions after upgrade.
Application rollback is allowed only within a declared schema compatibility window; otherwise
restore the complete recovery point. There is no promise of down migrations. Database-major upgrades
are a separate documented operation with matching PostgreSQL tools and acceptance evidence.

## Reviewable work packages and parallel ownership

These are proposed PR boundaries. Each topic branch declares its exact base and owns its file
boundary; parallel branches do not edit the same executable compositions or migration list. Merge or
retarget dependent changes in order only when authorized. Keep independent actual-diff review,
required checks, draft PRs and final-head CI evidence. No public image/repository publication or
remote deployment follows merely from a green local test.

| Package                      | Owned scope                                                                                                                                             | Dependencies and observable exit                                                                                                                                                                                                                                                                                        |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1 — read-only preflight     | Owned schema/role compatibility predicate, explicit operator preflight CLI, focused integration tests and ADR; HTTP readiness wiring follows separately | Can proceed in its own worktree without changing workspace projections or executable startup. Reject absent/ahead/mismatched schema and unsafe role; fixed payload-free status, no mutation or implicit migration                                                                                                       |
| S2 — release assembly proof  | `ops/self-host/` build/Compose definitions, release inventory tooling, ignored build context rules, isolated packaging smoke                            | Requires S1 and an agreed S3 isolation result before a supported recipe. Uses the pinned runtime/lockfile. Build a local nonroot image, serve real built CSP app, authenticate against synthetic OIDC, ingest actual DOCX, restart processes with retained isolated volume and resolve exact evidence; no provider call |
| S3 — parser boundary proof   | Owned isolated document-runner adapter/protocol, adversarial fixtures and focused integration tests                                                     | Independent research/proof first; needs explicit interface agreement before editing ingestion composition. Demonstrate no database/secret/unrelated-file/network access, bounded failure and unchanged exact extractor output/warnings                                                                                  |
| S4 — recovery and upgrade    | Private operator backup/restore tools, isolated previous-release/current-release harness and runbooks                                                   | Depends on a reproducible S2 artifact. Restore a complete synthetic matter and privilege state into a clean target; verify revoked access, immutable hashes, job reconciliation and explicit failed-upgrade recovery                                                                                                    |
| S5 — supported pilot profile | Published-in-repo administrator guide, compatibility/resource/support matrix, actual release SBOM/notices/signing/provenance definitions                | Requires S1–S4, security review and approved actual IdP test. An unfamiliar administrator installs, restarts, upgrades and restores on a clean supported host without vendor account/help                                                                                                                               |

The smallest first proof is the **S1 read-only preflight CLI**, with S3 isolation research/prototype
in parallel. Packaging follows the dependency tree S1 + S3 → S2 → S4 → S5. S4 recovery-fixture
design can proceed beside the earlier proofs without claiming a working restore. Do not implement a
pilot Compose recipe before its parser/network/credential isolation choices are reviewed, or call an
internal synthetic packaging proof firm-ready while recovery/support gates remain open. Use separate
worktrees and exact file ownership alongside UI work. Exact Node/pnpm versions come from
`.node-version` and `package.json`; direct dependencies remain at existing pinned versions. Select
exact base-image/OS/Python/PostgreSQL versions and immutable image digests as a reviewed S2 change,
with component licences and security support checked then. No floating `latest` release recipe and
no arbitrary dependency upgrades hidden inside packaging.

The bounded S1 proof should accept only explicitly supplied private application-role connection
configuration, use read-only bounded queries and emit a fixed status category plus non-sensitive
release/schema identity. The checks compare the complete known migration version/name/hash set, not
merely the largest version or the presence of one table. Exercise absent, behind, exact, ahead,
checksum/name mismatch and overprivileged-role cases against a fresh controller-owned database,
including assurance that no schema/data mutation occurred and supplied private values never appear
in stdout/stderr. A network or permission error is an unavailable/refused outcome, not a healthy
installation. No OIDC discovery, parser launch, provider call, bootstrap or user database is needed
for this first proof. A succeeding preflight establishes only these checks at that instant; it is
not whole-installation readiness or future authority. Root assigns its module/CLI/test paths before
implementation so concurrent workspace work retains exclusive ownership.

Recommended S2 source layout is `ops/self-host/` for actual owned runtime artifacts, `scripts/` for
repository orchestration, and dedicated isolated installation tests with explicit disposable volume
ownership. Keep business logic in the current server modules. Do not create empty packages for
future features or vendor-specific deployment folders without a working consumer. Release images
exclude `.local`, `.artifacts`, private evaluation material, credentials, test browser binaries,
experiment dependencies and the development bootstrap path. Preserve only the runtime material
actually needed by each process. The current API also inspects proposal bindings and candidate text,
so its isolated Python runtime is a real dependency; do not omit it based on the earlier
ingestion-only architecture.

## Acceptance ledger

At the original planning baseline all S1–S5 packages were unimplemented. Later independent drafts
implement read-only preflight, an isolated ingestion parser/descriptor boundary, service-scoped
secret files and API/database readiness. The readiness head is
`7278c7f7533aa47b3f46663dcbd317ea1cfcede0` in draft #24. This is partial prerequisite evidence, not
completion of S2–S5 or a merged installation.

The earlier product stack advanced beyond that branch's schema 8 through Tasks/schema 12 and manual
tables/schema 13. The current native continuation deliberately reconciles migration identities and
required/forbidden application privileges and covers **every supported parser consumer**: ingestion,
API proposal inspection and candidate-text comparison. Optional experimental candidate/model workers
are excluded from this artifact's manual profile. This closes the specific source-union gap;
container runtime, clean-host, operator and confidential-pilot acceptance remain separate. See the
[current audit](../research/legal-os-continuation-2026-10-29.md).

The native continuation adds a dedicated CI job for fresh artifact assembly, bundled startup and
restart, and populated restore/upgrade verification using owned synthetic inputs and disposable
targets. The [delivery record](../native-release-delivery.md) records local and exact-head remote
acceptance separately. This extends the existing PostgreSQL/protocol and built/Vite/forwarded
browser checks; it does not prove a container image, clean-host installation or a firm IdP. Never
reuse the persistent development cluster or add real secrets/accounts to CI.

Public readiness additionally requires repository naming/ownership, security reporting,
maintainer/support responsibilities, dependency/data/fixture rights and the existing
[public-release gate](../roadmap.md#public-release-gate). Browser notices do not inventory server
Node packages, Linux packages, container base layers or a future model's terms. Generate the SBOM
and third-party material from the actual final artifact; retain Apache-2.0 original-code licensing
without implying every distributed component shares it. Artifact signing/provenance must bind the
release commit, build inputs and immutable image identity. These are operator-facing engineering
outputs, not new lawyer navigation or a self-host status badge before acceptance.
