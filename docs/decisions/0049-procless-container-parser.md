# ADR 0049: Proc-less container parser and checked descriptor closure

Status: accepted for implementation, 1 November 2026. Actual image and clean-runner acceptance
remain required at the final source head.

## Context

[ADR 0048](0048-container-clean-runner.md) preserves Docker's protected system paths, empty outer
capabilities and the existing parser namespaces. Actual transferred-image verification at
`8985a66c3afc2eb3e6d744eaa2fb3a6ecd1bfcae` passed migration and identity operations but reported
`extraction/proc-mount/permission-denied`. Scoped kernel diagnostics contained no AppArmor denial.
The first source and native checks could not establish this Docker boundary.

Kernel procfs visibility restrictions explain why a new proc mount can fail when the inherited mount
has protected overmounts. Broadening AppArmor or seccomp cannot remove that kernel rule. The
untrusted parser only needs procfs to support the trusted Python bootstrap's descriptor enumeration;
document extraction and binding do not require it. See the
[primary research](../research/container-procless-parser-2026-11-01.md).

## Decision

For `linux-container-bubblewrap-v1`, construct an empty, read-only `/proc` directory instead of
mounting procfs. Keep the required user, PID, mount, network, IPC, UTS and cgroup namespaces,
capability drop, inner seccomp filter, fixed read-only interpreter/library/document mounts and
input/output/resource/time bounds. Keep the native `linux-bubblewrap-v1` invocation and its
proc-based descriptor bootstrap.

The container profile mounts one image-owned native executable at `/bootstrap`. This small C
launcher validates its fixed extraction or binding invocation, invokes
`SYS_close_range(3, UINT_MAX, 0)` and checks success before executing the fixed Python interpreter
and `/parser.py`. Only the two supported interpreter paths, media types and canonical bounded
offsets are accepted. Python receives a fixed environment. There is no arbitrary executable, command
string, configurable host path or environment-based test mode.

Closing the complete range covers descriptors above a subsequently lowered `RLIMIT_NOFILE`. An
unavailable or refused syscall prevents execution. There is no bounded descriptor loop, best-effort
Python fallback or procfs fallback. Failure diagnostics contain only fixed markers and enums, never
arguments, paths, descriptors, exceptions or document content.

### Build and distribution

Compile the owned source in a separate image stage using the same signed frozen Debian archive and
explicitly pinned compiler dependencies. Check the hardened binary's ELF interpreter and dynamic
dependencies against the already mounted libc/loader. Copy only the executable, owned source and
build provenance into the final image; compiler packages remain in the builder.

Retain source, binary and provenance hashes and builder package/source coordinates. Verify the exact
generated file closure and hashes at image startup. The native runtime inventory is copied without
changes; this executable belongs to the separate container adapter assets. The inventory does not
replace the existing public-distribution, signing or security-support gates.

### Independent verification

Local tests compile the same owned C source and exercise real extraction and binding in the
proc-less sandbox. Internal test seams follow the existing owned-program fixture pattern;
application factories do not accept runtime bootstrap paths from HTTP or environment settings. Test
link wrappers can refuse the syscall or inspect the fixed exec contract without production test
flags. Cover malformed invocations, failed descriptor closure and inherited descriptors above the
lowered limit. Preserve native parser regressions.

The actual-image adversarial probe cannot read nonexistent `/proc/self` entries. Instead, its
trusted parent observes the owned Python process through the outer container's procfs after an
explicit ready handshake. Bind that process to the spawned Bubblewrap tree, immutable executable
identity and kernel start time before and after observation. Verify all seven namespace identities,
empty capabilities, no-new-privileges and inherited filters from actual kernel records. Bounded
status messages and process discovery grant no authority to signal an arbitrary PID.

The untrusted fixture separately proves empty procfs, denial of inherited file/directory/pipe/socket
capabilities, process/thread/namespace creation, network and filesystem access, plus output/time
limits and recovery. Test-only status descriptors and probes are neither shipped nor mounted into
application services. Require independent source review, complete source regressions and the same
fresh-VM image/browser/restart/restore consumer as ADR 0048.

## Alternatives and consequences

- Granting `SYS_ADMIN`, unconfined security policies, host proc binds or unprotected Docker system
  paths would weaken the intended boundary and is rejected.
- A pinned Bubblewrap fork with a restricted proc mount would add upstream maintenance and kernel
  compatibility requirements. Stock pinned Bubblewrap does not supply that mount option.
- A parser-container broker is a different service and authority boundary. It remains possible if
  future workloads need it; it is unnecessary for this fixed document parser.

The parser loses process/global proc introspection intentionally. New dependencies that need it
require a fresh boundary decision and acceptance; they must not trigger a fallback. The owned C
launcher adds a small native trusted component whose source, build and hostile descriptor tests must
remain reviewable. Docker protections, native behavior and all operational release gates remain in
force.
