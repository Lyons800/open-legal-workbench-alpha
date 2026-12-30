# ADR 0050: Compose package and explicit installation administration

Status: accepted for implementation, 1 November 2026. Actual package execution and exact-head CI
belong to the delivery record; this decision does not establish a supported confidential pilot.

Continuation: [ADR 0056](0056-schema14-packaged-upgrades.md) adds the explicit schema-13 to 14
transition and new publication/adoption recovery proof. The same-schema scope below records this
decision's original checkpoint.

## Context

[ADR 0047](0047-native-release-recovery.md) defines the allowlisted runtime, complete schema-13
identity and isolated recovery rehearsal. [ADR 0048](0048-container-clean-runner.md) and
[ADR 0049](0049-procless-container-parser.md) add a confined image, checked proc-less parser and
independent image consumer. Draft #39 at `2b47cdd06412c4309084a9ea9468db33af005862` is the source
base for this continuation.

That image proof creates temporary synthetic resources through a test controller. Administrators
still need a persistent installation identity, explicit operations, private configuration, recovery
artifacts and an inspectable Compose package. A descriptor alone would not prove those workflows or
protect existing Docker volumes. The host should not need Node, pnpm, a source checkout or a hosted
control plane to operate the shipped artifact.

## Decision

### Package and host boundary

Ship an immutable package with the image archive and transfer identity, fixed Python
standard-library administrator/materializer programs, retained runtime/security metadata and the
exact scoped policies. Bind source, image, native bundle, schema and package file identities. Verify
the package and image before resource use; hashes remain integrity evidence under authorized
custody, not a signature or independent source-to-build attestation.

Record `packageSourceCommit` for the administrator adapter separately from `sourceCommit` for the
runtime/native bundle/image. The current administrator adapter can wrap a separately verified
historical schema-13 image only when the required historical Git objects exist, its complete
migration ledger matches, and its fixed container assets, security policies and runtime-lock bytes
match the current adapter's inputs. Do not relabel historical runtime bytes as a current image. The
baseline `2b47cdd` and new runtime are both administered by the current tools; this does not invent
a previously supported Compose release.

Target rootful Docker on Ubuntu 24.04, Linux amd64, enforcing AppArmor 4 and the required
unprivileged namespaces. The administrator runs as root with host Python; application compositions
remain UID/GID 10001. Select the exact checked Compose v5.6.1 Linux x86-64 executable. Bind the
Docker CLI to the local Unix socket and an owned empty client configuration under a restricted
environment, avoiding ambient remote contexts, proxy injection and configuration overrides. No
application receives the Docker socket, host PID namespace or administrator connection.

Generate one complete Compose model from bounded, typed nonsecret settings and canonical private
file paths. Reject dynamic interpolation and unsupported fields. Use one explicit document/project
with an empty environment file; render and validate the actual canonical Compose model privately
before execution. Inspect resulting Docker resources as well: a valid model is not proof of
effective runtime confinement.

Preserve the previous application's read-only root, all-capability drop, no-new-privileges, init,
private namespaces, protected system paths, scoped seccomp/AppArmor, bounded tmpfs and fixed
resource limits. Disable the API-specific image healthcheck on ingestion and one-shot operators. The
nested document parser retains all seven namespaces, its inner syscall filter and checked descriptor
closure without a network route. No fallback, privileged mode, outer `SYS_ADMIN` or unconfined
policy is introduced.

### Explicit API networking change

Give the trusted API an internal data network and a separate noninternal edge bridge. Publish only
its fixed HTTP port on host loopback for an externally administered HTTPS reverse proxy. The proxy
must preserve the canonical public Host; neither forwarded headers nor incoming browser input select
the public origin. PostgreSQL, ingestion and operator compositions remain on the internal data
network, without published ports or the edge attachment.

The API's general outbound connectivity is a deliberate change from ADR 0048's internal-only
acceptance topology. It permits configured HTTPS OIDC discovery, token and key requests to an
external provider. It does not enforce a destination allowlist, approve a firm IdP, isolate API from
other edge peers or make external model processing local. Optional model/candidate/connector
dispatch remains unavailable in the manual release profile. The parser's independent network
isolation is unchanged. Require actual acceptance of this new topology.

### Secrets, resources and interrupted operations

Mount only individually validated private file leaves, read-only and scoped to each composition. Do
not rely on Compose secret UID/GID/mode fields for file sources. Keep actual ownership and modes
compatible with the existing runtime secret reader; do not emit secret values in Compose,
environment dumps, command arguments, errors, logs or reports. Runtime services share the
constrained application SQL role through distinct files; migration and identity operations use their
separate administrator input only when explicitly invoked.

The administrator creates fresh random installation-scoped networks and volume, recording successful
creation receipts and exact inspectable identities. Declare these resources external to Compose so
Compose does not own their lifecycle. Persist the installation state privately and serialize
mutations. Reinspect resources before operations; a matching name or label does not grant authority
to adopt or delete an existing object. Stop only captured owned containers. Provide no global prune,
volume deletion or automatic traffic switch operation.

Root-operated package, installation, input and backup paths require trusted root-owned ancestry;
leaf permissions alone do not prevent replacement through a writable parent. Permit only protected
root-owned sticky shared roots as a bounded exception, with a root-owned private directory beneath
them. The acceptance runner must copy artifacts into that custody before root administration rather
than execute the adapter from an unprivileged checkout.

Record incomplete phases conservatively. An operation interrupted between creation and receipt
persistence can leave an unrecorded object: do not discover its name and guess ownership on retry.
Do not silently repair, reset or reseed an existing database. Administrators retain failed state and
owned recovery artifacts for inspection; explicit operations must refuse identity drift.

### Installation and routine operation

Keep initialization, installation, identity operations, start, stop, status, backup, restore and
upgrade explicit. Installation verifies package/host/policies, creates only fresh owned resources,
starts PostgreSQL, runs the image's explicit migration/role preparation, and checks preflight and
parser startup before opening runtime service. Identity provisioning and exact issuer/subject
linking are separate audited operations. API/worker startup never migrates or provisions identities.

Observe captured container state and effective image/policy after commands; Compose command exit
alone is insufficient. API readiness establishes bounded database/schema/role compatibility, not
identity availability, worker freshness or whole-installation/legal acceptance. Status and reports
contain bounded identities and fixed outcomes without client text or credentials.

### Backup, restore and bounded upgrade

Take a consistent custom-format database archive with the same pinned PostgreSQL tools and preserve
ownership and ACLs. Record byte identity and private recovery metadata, including exact source,
image and schema. Original documents currently live in PostgreSQL; configuration, secrets,
certificates and external IdP state do not. A future external blob adapter requires coordinated
backup changes rather than inheriting database-only coverage.

Restore only trusted, digest-bound archives into a different fresh installation and volume. Create
the documented constrained application role explicitly, including `NOINHERIT`, no administrative
attributes and no memberships. Check fresh-target state and restore transactionally with error-stop
semantics. Do not use `--clean`, overwrite a populated target, copy unrelated cluster roles or adopt
another installation's data. Preserve histories and verify current preflight/parser and application
behavior before any separately authorized traffic switch.

This milestone's upgrade is an explicit replacement by another verified schema-13 artifact after
stopping runtime and retaining a recovery point. Require the exact complete migration ledger and
accepted role policy on both sides. Do not claim a schema migration, older-supported-release
compatibility, down migrations or a database-major upgrade. The separate native schema-12 → 13
rehearsal remains accurately named. Actual CI must exercise two distinct clean source/image
identities; a same-image restart is not upgrade evidence.

Failure leaves traffic stopped and preserves the recovery point. There is no automatic old-image
restart or traffic restoration. Reconcile post-snapshot authority, sessions and unknown external
effects before reopening recovered data. The manual profile retains disabled external dispatch;
recovery cannot establish that a remote effect never occurred.

## Alternatives and consequences

- A hand-edited Compose template is familiar but exposes interpolation, ambient configuration and
  unreviewed policy changes. The generated inspectable model keeps supported changes bounded.
- Letting Compose create or remove volumes is shorter but makes name reuse/adoption part of the
  lifecycle. The administrator retains explicit ownership and never ships destructive cleanup.
- An internal-only API preserves the previous network topology but cannot serve the configured
  external IdP workflow. Destination-enforcing egress mediation is a separate possible boundary;
  this change discloses ordinary API egress instead of implying such enforcement exists.
- A hosted secret manager, installer service or Kubernetes controller would introduce new
  dependencies without a demonstrated need. Private files and local explicit administration keep the
  initial installation independent.

The root administrator and Docker daemon remain trusted. Durable private state prevents routine
confusion and refuses drift; it is not protection against a malicious root operator. Plaintext
archives are sensitive and require protected custody. Confidential use still requires tested
encryption/key recovery, off-host backup durability, actual firm identity/TLS, monitoring and
sizing, security support/signing, independent administrator acceptance and the existing
document/legal quality gates.

## Verification

Require independent review of actual package, lifecycle and acceptance diffs; meaningful model,
private-file, ownership substitution, interrupted-operation, archive and artifact refusal tests;
complete source regression checks; and real execution on a fresh supported runner. Build and
transfer the exact image/package independently, then run the shipped administrator interface for
install, identity, built-browser DOCX/evidence/review/task/table work, stop/start, a distinct
schema-13 artifact upgrade and fresh-volume restore. Verify retained originals, sessions and saved
history, actual confinement/network membership, negative refusal paths and captured cleanup in the
synthetic test controller. No cleanup command is added to the administrator product to satisfy
tests.

See [primary research](../research/compose-administration-2026-11-01.md) and the
[administrator guide](../../ops/self-host/compose/README.md). Results must state their exact
source/image and measured scope; document existence does not complete acceptance.
