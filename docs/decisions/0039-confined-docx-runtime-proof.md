# ADR 0039: Separate confined Node/WASM read-only adapter

Status: implemented experimental boundary; no product upload or editing integration.

## Context

The compiled engine proofs establish bounded mapping and saved-output behavior. They execute trusted
synthetic inputs in a development process and do not isolate that runtime from application
credentials or the host. The web proposal inspection in
[ADR 0037](0037-proposal-docx-target-inspection.md) is a separate bounded Python read. Its limits do
not confine Node/WASM, and the independently reviewed Python isolation stack must not be weakened to
accommodate another runtime.

Node's runtime needs V8/libuv threads and a different virtual-memory envelope. A successful startup
does not establish filesystem/network denial, hard task/memory limits or reliable cleanup. The next
useful boundary is a fixed internal adapter with actual read-only compiled projections and
nonvacuous hostile controls before any document mutation is wired to a worker.

## Decision

Keep the implementation in excluded `experiments/document-engines/confined-runtime-proof`. Use the
distinct `linux-docx-node-wasm-v1` profile and no application configuration switch. The controller
verifies the full 227-file build receipt without importing the engine. It privately stages those
assets, the pinned Node binary, seven explicit ELF libraries, a compiled owned C bootstrap and fixed
JS entries/helpers. An exact 241-file manifest and expected hash bind the invocation. Reject
changed, missing, extra, symbolic/hard-linked or group/world-writable assets. Digests are integrity
evidence, not signatures.

A uniquely named transient nonroot user systemd scope provides delegated cgroup v2 CPU, memory and
task controllers. The trusted supervisor moves into its own leaf, establishes and verifies fixed job
limits before execution, and receives no user-selected command, environment, mount or limit. The job
has 1 GiB memory, zero swap, 64 tasks and one CPU of quota; its ancestor has 1.5 GiB and 96 tasks.
CPU time is 15 seconds, wall time 20 seconds, secondary virtual address space 16 GiB and
descriptors 64. Output and input limits supplement the kernel controls. Missing delegation or
namespaces fail closed; no subprocess-only or hosted fallback is available.

Bubblewrap supplies separate user/mount/PID/network/IPC/UTS/cgroup namespaces, drops capabilities
and disables nested user namespaces. Only the verified runtime/entry/native libraries and isolated
device setup and read-only `/proc` are visible. No application tree, credential, database socket,
host temporary directory or cgroup controller is mounted. A Linux x86-64 seccomp allowlist rejects
other ABIs, process creation, sockets, filesystem writes and privileged operations. Only exact
same-thread-group pthread flags are allowed; clone3 returns ENOSYS to use that constrained fallback.
Two read-only scheduling getters required by measured V8 startup are permitted; scheduling setters
remain denied. The trusted C bootstrap enumerates and verifies closure of **all** inherited
descriptors above stderr before fixed Node execution, including descriptors above the new open
limit.

The child accepts a single closed canonical JSON `project` frame binding the original bytes/hash,
independent source projection and expected runtime manifest. It initializes the actual compiled
engine only inside confinement. Read-only mapping checks repeated body and cell locations, exact
Unicode hashes, private handle consistency, unchanged session version and repeated package-manifest
reads. The retained response contains only source bindings and observations, never executable
session handles. An engine checkpoint hash is not an original or saved-file hash.

Process success alone is insufficient. The supervisor drains bounded streams, kills the whole job on
failure/deadline, waits for its child, verifies no remaining processes/threads, and reads kernel
event/usage counters. The Node owner waits for supervisor close and confirms its own scope stopped
before returning. A valid early response cannot bypass this lifecycle. All public adapter errors are
fixed; raw runtime/system-manager diagnostics are not returned.

CPU accounting requires `usage_usec` and recognizes only known kernel counters, including optional
`nice_usec` and `core_sched.force_idle_usec`. The latter is emitted when `CONFIG_SCHED_CORE` is
enabled in
[upstream Linux](https://kernel.googlesource.com/pub/scm/linux/kernel/git/torvalds/linux/+/v6.8/kernel/cgroup/rstat.c).
Unknown counters still refuse. The proof controller prints only bounded public host versions and
counter names before execution, so a failed run retains prerequisite diagnostics without exposing
runtime errors, document text or paths.

## Alternatives and consequences

- Reusing Python's deny-all-thread and 256 MiB policy prevents legitimate runtime startup. Weakening
  it would change an independently reviewed boundary; this adapter instead owns a separate profile.
- Node permission flags are useful guardrails but do not isolate compromised native code. A
  thread-clone rule or JavaScript heap limit alone cannot bound total job memory/tasks.
- A larger ordinary child process or wrapper timeout leaves host filesystem/network authority and
  descendant cleanup unresolved. Hard cgroups and namespace restrictions address distinct concerns.
- Sharing application mounts to satisfy runtime initialization leaks authority. Verified local
  staging is explicit and includes only required runtime/owned proof material.
- Generic executable/mount/environment inputs would turn a narrow adapter into a general execution
  service. The hostile probe is a fixed code-only experimental entry and never a product interface.

This requires a documented operator resource-controller prerequisite. The proof does not configure
the host or install persistent units. CI prepares its disposable Ubuntu host explicitly and fails if
that host cannot supply the required profile. No production or development database is involved.

## Verification and remaining gates

Four existing owned controls must yield 14 eligible bindings and one explicit header exclusion.
Eight inode/type controls prove inherited file/directory/pipe/socket capabilities at 31 and 511
unavailable without confusing Node's legitimate descriptors with inherited authority. Other controls
attempt real unmounted-file and listener access, writes and spawning the existing mounted Node.
Kernel counters must establish task and OOM refusal; CPU uses measured usage plus a wrapped monitor
termination status, distinct from wall timeout. Floods, invalid frames and success-then-hang must
refuse with complete cleanup. Prerequisite/tamper tests cannot substitute for started-payload
denial.

The first Worker stress test stopped before the task-cap event and was not credited as a kernel task
proof; its precise earlier limit was not established. A fixed native libuv pool stressor changes
only its own process environment after entry to request 128 threads. It must trigger the unchanged
64-task kernel cap. Bubblewrap encodes the CPU-killed inner Node as exit 137; the counter
requirement prevents that status alone from being called a CPU-limit proof. No OS budget was
increased to obtain the final gates. Historical reports and all forty legacy fixture hashes remain
exact.

Next, separately prove mutation/validation in this boundary and implement durable
unapproved-candidate commands with complete immutable lineage, outbox fencing, idempotency,
authorization at execution and commit, recovery and cancellation. This read-only adapter does not
complete those requirements or the preservation matrix, final-byte receipt authority, Microsoft Word
acceptance, release rights/SBOM, supported installation or general engine adoption.

The limits here apply per job. Product worker admission and concurrency quotas remain part of the
durable execution boundary; a serial proof is not multi-tenant capacity or overload acceptance.

Primary references: [cgroup v2](https://docs.kernel.org/admin-guide/cgroup-v2.html),
[systemd resource control](https://www.freedesktop.org/software/systemd/man/latest/systemd.resource-control.html),
[transient execution](https://www.freedesktop.org/software/systemd/man/latest/systemd-run.html),
[Node permissions](https://nodejs.org/api/permissions.html) and
[Node Worker resource limits](https://nodejs.org/docs/latest-v24.x/api/worker_threads.html). The
fixed profile and acceptance design are our architectural inference from these mechanisms and the
measured controls, not a vendor certification of this platform.
