# Confined read-only Node/WASM proof

This excluded experiment runs the previously compiled engine inside a separate fixed
`linux-docx-node-wasm-v1` OS profile. It imports no engine code in the controller and adds no
application endpoint, uploaded-file integration, mutation, save, candidate or hosted dependency.

The worker opens four owned structural controls, reads the same session twice, compares exact source
paths and UTF-8 hashes against the independent Python projection, and checks unchanged session
version/package manifest and original bytes. Required totals are **14 resolved bindings and one
explicit header exclusion**. Private session handles never leave the owning child. The engine's
`main-plain-paragraph-v1` projection is distinct from the web inspection's narrower extraction
profile.

## Runtime and host prerequisites

Use the repository-pinned Node 24.22.1 on a nonroot Linux x86-64 host with Python 3.12/3.13, a C
compiler, Bubblewrap supporting disabled nested user namespaces, `prlimit`, a working user systemd
manager and delegated cgroup v2 CPU/memory/pids controllers. No helper installs packages, changes
host policy or creates a persistent unit. Missing prerequisites fail; there is no unsandboxed
fallback. Local evidence is measured on Debian 13; Ubuntu 24.04 is the CI target, not a general
installation compatibility claim.

The exact compiled build/receipt must already exist. Acquisition and compilation remain explicit:

```sh
node experiments/document-engines/live-session-proof/build-engine.mjs --acquire --install-workload --native-tests --build
pnpm document:confined-proof
```

The default proof does not download or rebuild the engine. It runs deterministic policy tests and
the serial Node staging, protocol, projection and hostile suites. `--record` intentionally updates
only this experiment's retained result:

```sh
pnpm document:confined-proof -- --record
```

Normal output and private staged bundles remain under ignored
`.artifacts/docx-confined-runtime-proof/`. No DOCX or third-party binary is added to Git or uploaded
by the new CI artifact step. All fixtures are existing owned synthetic controls; all forty legacy
hashes and four historical proof reports must remain exact.

## Owned boundaries

- `bundle.mjs` verifies all 227 upstream compiled files against the existing reviewed build receipt
  before staging, then pins the current Node binary, seven fixed ELF libraries, native bootstrap and
  fixed JS helpers. All 241 files are regular, separately copied and read-only. Unknown/missing,
  changed, linked or group/world-writable assets refuse. Staging identity is supplied explicitly to
  the launcher.
- `linux.mjs` creates a uniquely named transient user scope with bounded ancestor resources. Its
  trusted `supervisor.py` verifies the expected manifest hash and complete inventory before job
  creation, releases no raw diagnostics, creates a separate cgroup leaf, and kills/reaps/checks it
  empty before reporting. The owner also confirms the scope stopped. It never stops another unit.
- `policy.py` owns the fixed Bubblewrap/mount/syscall/resource profile. `bootstrap.c` closes and
  verifies every inherited descriptor above stderr before executing fixed Node arguments. No Python,
  application tree, secrets, host temporary directory or cgroup tree is mounted into the child.
  Sockets are denied inside a separate network namespace. Node-created event-loop descriptors remain
  legitimate.
- `worker.mjs` accepts only the closed canonical `project` protocol, initializes the actual engine
  inside confinement and emits sanitized observations. `protocol.mjs` rejects stale hashes, altered
  coordinates, malformed/trailing frames, private handles and save/candidate claims.
- `probe.mjs` is a separate fixed hostile test entry. Its mode and synthetic denial targets are
  code-owned experiment controls, not HTTP, environment or plugin execution selectors. The same OS
  profile applies to project and probe jobs.

## Enforcement and proof limits

Each job has 1 GiB memory, no swap, 64 tasks, one CPU of quota, a 15-second CPU limit, 20-second
wall deadline, 16 GiB secondary virtual-address limit and 64 open-descriptor limit. Its trusted
supervisor has a separate leaf under a 1.5 GiB/96-task ancestor. Source input is at most 12 MiB of
framed JSON; child stdout is at most 1 MiB and stderr 4096 bytes. Only the exact same-process
pthread clone flags are permitted; clone3 returns ENOSYS for the constrained fallback. Process
clones, sockets, nested namespaces and writes are refused. This leaves the Python parser profile
unchanged.

The hostile matrix requires actual entry execution and kernel observations, not a setup failure
reported as a denial. It covers six namespaces, real unmounted synthetic files and a listening
socket, eight inherited inode/type controls at descriptors 31 and 511, file writes, spawning the
existing mounted executable, native task exhaustion, output floods, early-success-then-hang, CPU,
OOM and malformed output. Resource failures must leave an empty/reaped job and stopped scope. CPU
evidence uses kernel usage plus the monitor's wrapped signal status; OOM and tasks require their
kernel event counters. Staging/prerequisite refusals are a separate test category.

The staged manifest and enforcement-source digests are local integrity/provenance evidence, not a
signature, authenticated release, hermetic build or protection from a malicious host administrator.
The trusted host and private staging owner remain outside the child threat boundary. These finite
owned controls do not certify arbitrary hostile uploads or complete kernel/runtime exploit
resistance. Distribution rights/SBOM, broader editing, Word acceptance and supported installation
stay open. See [ADR 0039](../../../docs/decisions/0039-confined-docx-runtime-proof.md).

The separate [confined candidate proof](../confined-candidate-proof/README.md) reuses this OS policy
through a fixed schema-2 `literal-candidate-v1` manifest with five additional verified assets. Its
in-memory mutation/save operation does not grant filesystem writes or change resource limits.
Default schema-1 manifests retain the 241-asset read-only contract; program/capability mismatches
refuse before execution. The new proof owns independent final-byte validation and fresh reopens.
