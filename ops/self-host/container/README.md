# Container runtime proof

This packages the current manual workspace as a Linux amd64 image and verifies it on a fresh,
separate CI runner. It is a continuation of
[ADR 0047](../../../docs/decisions/0047-native-release-recovery.md) and
[ADR 0048](../../../docs/decisions/0048-container-clean-runner.md). Actual acceptance belongs to the
exact-commit PR checks and generated reports, not the existence of a Dockerfile.

The bounded target is rootful Docker on Ubuntu 24.04 with enforcing AppArmor 4, unprivileged user
namespaces and the committed scoped policy. Rootless Docker, Desktop, SELinux and ARM need their own
acceptance. A firm installation also needs approved identity, TLS/proxy administration, encrypted
backup/key custody, workload/retention policy, credential rotation and support ownership.

## Build from a reviewed checkout

Use the pinned Node and package manager and choose a private, owned, existing output parent. Keep
all outputs outside Git. Install only locked dependencies without lifecycle scripts as documented in
the repository development guide, then:

```sh
pnpm build
node scripts/release-assembly.mjs assemble --output /absolute/private-parent/native
node scripts/container-package.mjs stage \
  --bundle /absolute/private-parent/native \
  --output /absolute/private-parent/container-stage
docker buildx build --platform linux/amd64 --load \
  --build-context bundle=/absolute/private-parent/container-stage/bundle \
  --iidfile /absolute/private-parent/image-id \
  --file /absolute/private-parent/container-stage/context/Dockerfile \
  /absolute/private-parent/container-stage/context
```

The native bundle and staging output must not exist. Staging rechecks the native inventory before
and after copying, including dependency links, and sends only that bundle and fixed assets to the
builder. No checkout, test fixture, evaluation, private configuration or local state is a build
context. Dirty source is explicitly identified; release acceptance must use the intended clean
commit and a fresh source build.

`runtime-lock.json` records exact Node, Debian and PostgreSQL image digests, signed Debian snapshot
suites and pinned direct packages. The final runtime copies Node's binary and licence rather than
shipping a package manager or build toolchain. It preserves installed OS notice material and records
binary/source package versions and notice hashes. Keep the actual image identity and its expected
source/bundle metadata in authorized custody. Neither hashes nor private CI transfer are signatures.
A separate pinned compiler stage builds the owned proc-less parser launcher. The final image retains
its source, binary and build-provenance identities without compiler packages. This inventory is not
a formal OS SBOM, public-distribution source compliance review or security support commitment. Do
not publish a registry image on the strength of this internal proof.

## Runtime contract

The image entrypoint is `/usr/local/bin/node /opt/container/run.mjs`; the default command is `api`.
Allowed commands are `api`, `ingestion`, `migrate`, `identity`, `preflight` and `parserVerify`.
Unknown commands and conflicting profile settings refuse. The launcher verifies the exact native
inventory, image assets, security identities, runtime versions and retained notices before dispatch.
Operators remain separate explicit commands; startup never migrates, provisions or seeds.

The native bundle is at `/opt/workbench`. Image metadata and OS inventory are at
`/opt/container/container-metadata.json` and `/opt/container/os-inventory.json`. UID/GID is fixed
to 10001. API and ingestion select `container-manual-v1` and `linux-container-bubblewrap-v1`;
development identity and optional model/candidate execution remain unavailable in this profile.

The application-container policy requires an init process, private IPC/PID/cgroup namespaces, all
capabilities dropped, no-new-privileges, a read-only root, bounded noexec/nosuid/nodev temporary
space and CPU/memory/PID limits. It uses `security/seccomp.json` and the named enforcing
`legal-workbench-container-v1` AppArmor policy. Keep Docker's protected system paths. No privileged
mode, outer `SYS_ADMIN`, host proc mounts or unconfined security policies are supported.

The AppArmor policy is an explicit operator installation on the Docker host. The CI proof loads only
this named policy, checks enforcing mode and leaves global defaults intact. Review policy changes
before loading them. Docker's default policy alone cannot run this nested parser. The container
parser retains the fixed interpreter/library mounts, all seven namespaces, inner seccomp and
resource limits. [ADR 0049](../../../docs/decisions/0049-procless-container-parser.md) defines its
empty `/proc` and small image-owned C launcher: checked `close_range(3, UINT_MAX, 0)` closes
inherited descriptors before fixed Python execution. No proc bind or descriptor-limit loop is used.
Missing or refused closure prevents execution. The native profile keeps its existing proc-based
bootstrap; there is no unsandboxed fallback.

Supply each service only its own private read-only file leaves. API receives its application DB and
OIDC secret; ingestion receives its own application DB file. Explicit migration/identity operators
receive only their administrator input. The two runtime DB files currently use the same constrained
SQL role. Host secret leaves must actually be readable by UID 10001 and private, for example owned
by 10001 with mode 0600. A mount descriptor does not repair file ownership. Keep credentials outside
Git, the image and command-line values; see the
[identity guide](../../../docs/identity-and-worker.md).

The image healthcheck is API-specific. Disable it for ingestion, one-shot operators and the
adversarial probe. API readiness means bounded database/schema/privilege compatibility; it does not
establish worker freshness, identity-provider availability or whole-installation health.

## Reproduce clean-runner acceptance

The archived [container workflow](../../../docs/historical-workflows/container-proof.yml) builds on
one fresh VM, exports the actual image and transfers it through a short-retention private CI
artifact. A second fresh VM checks archive/source/image identity before loading it and never
rebuilds the application image. The separate pinned PostgreSQL image is pulled explicitly.

The test controller needs pinned Node, locked repository dependencies, Chromium/OpenSSL, access to
the rootful Docker daemon and permission to load the scoped AppArmor policy and change ownership of
only its generated synthetic credential files. Compiled fixture helpers and browser tools are
controller dependencies, never application-container mounts. This is measured clean-runner image
acceptance, not a universal host installer or independent-administrator signoff.

After loading the image and scoped policy, invoke the harness with the actual immutable image ID and
an absent absolute report filename whose parent already exists:

```sh
node scripts/container-clean-host.mjs \
  --image sha256:THE_ACTUAL_64_HEX_IMAGE_ID \
  --report /absolute/private-parent/clean-runner-report.json
```

The placeholder above is intentionally invalid until replaced. The controller accepts no existing
database URL, network, volume or cleanup target. It creates random labelled resources and records
successful creation identities. Cleanup rechecks those identities; it never prunes global state or
adopts a pre-existing volume. Existing developer and firm data are untouched.

The actual image runs explicit migration, identity provisioning, preflight and both parser startup
operations. A separate container using the same image and policy receives the audited adversarial
probe over stdin; no probe is shipped in the image or mounted into services. The trusted probe
parent verifies the final owned Python process namespaces, capabilities and filters through its
outer kernel view; document code receives an empty proc directory. High inherited file, directory,
pipe and socket descriptors must be inaccessible. Browser verification uses synthetic HTTPS OIDC and
the built CSP workspace for DOCX ingestion, exact evidence, reviews, tasks, criteria and table
decisions. The loopback HTTPS proxy reaches the verified owned API IPv4 address on the internal
bridge at port 4310. That target is rechecked after restart or restore; no application port is
published and the internal network's egress restrictions remain in place. Original bytes, sessions
and history must survive application and PostgreSQL restart, then custom-archive restoration into
another fresh owned database volume. Dump/restore tools come from the same pinned PostgreSQL image,
and ownership/grants are preserved.

The synthetic database archive stays in the owned PostgreSQL container's private `/tmp` tmpfs.
Transfer uses a fixed `docker exec cat` operation with bounded binary capture, `PGDMP` header/size
checks and a new mode-0600 host file. Restore consumes the exact recorded bytes after digest
verification. `docker cp` cannot copy this tmpfs file; no extra mount or privilege is added to work
around that limitation.

A pass report is written only after assertions and owned cleanup succeed. Only bounded synthetic
identities/results are retained by CI; private fixture inputs, TLS keys and database archives are
excluded. The native [recovery rehearsal](../recovery.md) separately covers its fuller synthetic
history and historical adjacent failure/success exercises from schema 12 → 13 through 22 → 23. The
separate [Compose upgrade guide](../compose/upgrade.md) permits only exact adjacent transitions; its
current packaged rehearsal covers genuine schema 22 → 23 and encrypted recovery. These separate
proofs do not establish a direct schema-15 `main` → schema-23 Compose upgrade. This container proof
does not claim a previous supported-image upgrade, database-major upgrade, encrypted-key recovery or
operational RPO/RTO.

Broader DOCX/native Word acceptance and artifact approval/export remain governed by their existing
gates. Container packaging does not establish legal quality or authorize confidential firm use.
