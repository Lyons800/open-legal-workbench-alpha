# ADR 0048: Container runtime and independent clean-runner verification

Status: accepted for implementation, 31 October 2026. Actual image execution and final-head CI
results belong to the delivery record; source changes alone do not close this gate.

## Context

[ADR 0047](0047-native-release-recovery.md) produced a verified native schema-13 runtime and
populated same-major PostgreSQL restore/schema-transition proofs. Draft #38 at
`4eecfff30e584630e4a9503655a58ee437c90176` is the exact base for this continuation. Its native
artifact is deliberately separate from container and clean-host acceptance. The development host
still has no container daemon; fresh CI runners must execute the actual image.

The native Bubblewrap invocation cannot simply run under Docker's defaults. Docker's seccomp policy
blocks namespace/mount setup. Bubblewrap's native namespace-count control also writes through its
original proc descriptor to `/proc/sys/user/max_user_namespaces`, which Docker correctly protects.
Removing engine confinement or granting `SYS_ADMIN` would defeat the intended runtime boundary.

## Decision

Keep container packaging as an adapter to the existing native runtime, not a new application
architecture. Preserve migration SQL, wire contracts, model availability defaults and authority. The
API and ingestion worker remain separate compositions with the same constrained SQL principal;
separate credential files do not imply distinct database roles.

### Image and build ownership

Stage a verified native bundle as one named build context and a fixed allowlist of image assets as
the other. Never send the checkout, local state, credentials, evaluations or experiment dependencies
as a Docker context. Preserve contained dependency links verbatim and reverify the copied bundle.

Use exact Linux amd64 official Node/Debian image digests and frozen, signed Debian main, updates and
security repositories. Copy only the pinned Node binary and its licence into the final Debian
runtime. Install the explicitly pinned Python, Bubblewrap, util-linux and runtime libraries; do not
ship npm, build tools, test issuers, probes or optional worker executables. Preserve OS copyright
and common-licence files and record installed binary/source package versions and notice digests.
Bind the original bundle, fixed assets and security policy to image metadata and source labels.

This inventory is not a formal SPDX SBOM, signature, vulnerability certification or complete public
redistribution/source-offer acceptance. Frozen versions need a deliberate reviewed update policy;
pinning does not establish ongoing security support. Private CI image transfer does not publish a
registry image.

The image runs as UID/GID 10001 without a root bootstrap. Verify its bundle and image-owned metadata
before selecting one of the six existing explicit compositions. API/ingestion use
`container-manual-v1` paired only with `linux-container-bubblewrap-v1`. Conflicting profiles,
development identity, operator credentials and optional processing configuration remain refused.
Migration/identity commands remain deliberate operator actions rather than startup hooks.

### Explicit nested parser profile

Keep `linux-bubblewrap-v1` unchanged. The new container profile preserves fixed parser operations,
namespace separation, read-only mounts, capability drop, seccomp, descriptor closure, bounded input,
output, CPU/memory/wall limits and cancellation. It omits `--disable-userns` and
`--assert-userns-disabled`: the untrusted interpreter instead inherits the existing inner seccomp
filter, which denies namespace/process creation. Actual image execution also exposed a protected
proc-mount incompatibility. [ADR 0049](0049-procless-container-parser.md) supersedes that initial
container bootstrap: use an empty parser `/proc` and an owned checked-close native launcher. Native
invocation remains unchanged. Prove isolation in the actual image; there is no development
subprocess fallback.

Use an identified immutable Moby seccomp baseline and an explicit reviewed delta for fixed
Bubblewrap setup. Constrain the additional clone flags and user-namespace remapping operation;
retain denial of arbitrary namespace operations and sensitive kernel calls. A separately named
enforcing AppArmor profile permits the required namespace-local mounts while retaining sensitive
proc/sys restrictions. Preserve Docker's read-only/masked system paths. Do not use privileged mode,
host namespace mounts, `SYS_ADMIN`, `systempaths=unconfined`, or unconfined security policies.

API and worker containers drop all outer capabilities, require no-new-privileges and private
namespaces, use a read-only root and bounded tmpfs, and set memory/CPU/PID limits. Supply only their
individual read-only credential leaves. File ownership and mode must already satisfy the existing
private-secret reader; a Compose file cannot silently repair ownership of a host bind-mounted file.

### Independent verification runner

Build the image on one fresh CI VM, export its actual immutable image ID and archive, and bind them
to the exact source commit and archive digest. A second fresh VM checks that transfer before loading
the image and verifies the loaded ID/source label. It must never rebuild the application image. The
artifact channel and operator custody remain trusted; hashes are not signatures.

The verification controller may use host Node, Chromium and synthetic fixture helpers. Those are
test-control dependencies, never runtime application dependencies or mounts. Application containers
must receive no checkout, host `node_modules`, host Python or host PostgreSQL. This is bounded
clean-runner image acceptance, not proof of arbitrary fresh machines or independent firm operators.

The controller owns random labelled Docker resources and records creation capabilities. Reinspect
their identities before operations and cleanup. Never adopt existing resources, prune global state,
force-remove volumes or weaken the native PostgreSQL ownership guard. Keep existing development and
firm databases out of scope. A cleanup failure suppresses the passing report.

Use synthetic HTTPS OIDC with a private bridge-bound issuer and loopback workspace TLS proxy. The
proxy targets the verified owned API IPv4 address on the internal bridge at port 4310, refreshed
after each runtime restart or restore; application ports are not published. Preserve the internal
network's egress restrictions. Run the actual image's parser verification, migration, identity,
preflight, API and ingestion commands. Reuse the existing browser workflow for DOCX ingestion, exact
originals/evidence, reviews, personal tasks, criteria and table decisions. Verify session and saved
history across application and database container restart, then restore a matching-toolchain custom
archive into a different fresh owned volume and repeat retained-state assertions through the actual
application image.

The container rehearsal does not inherit the native harness's complete fixture coverage or claim a
previous-supported-image upgrade. The pinned native schema-12 → 13 failure/success proof remains
separate evidence. Database-major upgrades, encrypted backup/key custody, post-snapshot authority
and unknown external effects retain their existing operational gates. External dispatch stays
disabled.

## Verification and remaining gates

Require independent actual-diff review, complete quality/integration/browser checks, context and
transfer refusal tests, actual image build, image-level adversarial parser checks, and the fresh
runner's HTTPS/browser/restart/restore proof. Inject the probe through stdin into a separate owned
container using the production image and policy; do not ship a test executable or mount source into
application services. Reports contain only bounded identities, counts and results and emit after
owned cleanup succeeds.

The initial target is rootful Docker on Linux amd64 with the required AppArmor/kernel profile.
Rootless engines, Docker Desktop, SELinux, ARM, arbitrary distributions, firm IdP compatibility,
operator administration, credential rotation, workload/retention policy, signing and support
ownership require separate measured acceptance. Broader DOCX/Word and artifact approval/export gates
are unchanged. A passing synthetic container check does not authorize a confidential pilot.

See [primary research](../research/container-release-2026-10-31.md).
