"""Original fixed policy for the separate experimental Linux Node/WASM profile."""

import os
import struct

PROFILE_ID = "linux-docx-node-wasm-v1"
MAX_INPUT = 12 * 1024 * 1024
MAX_OUTPUT = 1024 * 1024
MAX_ERROR = 4096
JOB_MEMORY = 1024 * 1024 * 1024
SCOPE_MEMORY = 1536 * 1024 * 1024
JOB_TASKS = 64
SCOPE_TASKS = 96
CPU_MAX = "100000 100000"
WALL_SECONDS = 20
PROBE_MARKER = b"DOCX_PROBE_STARTED\n"
CANDIDATE_MARKER = b"DOCX_CANDIDATE_STARTED\n"
MAX_FAILURE_BYTES = 1024
# Kept identical to protocol.mjs by cross-language behavioral tests.
FAILURE_CHECKPOINTS = {
    "candidate": {
        "request-validated": "operation-incomplete",
        "engine-initialization": "operation-incomplete",
        "source-open": "operation-incomplete",
        "source-structural-read": "structural-read-failed",
        "source-structural-bind": "structural-binding-failed",
        "target-crosscheck": "target-crosscheck-failed",
        "literal-replacement": "operation-incomplete",
        "replacement-result": "replacement-result-invalid",
        "live-reprojection": "operation-incomplete",
        "live-text-inventory": "text-inventory-mismatch",
        "candidate-save": "operation-incomplete",
        "in-process-reopen": "operation-incomplete",
        "reopened-text-inventory": "text-inventory-mismatch",
        "original-integrity": "input-integrity-failed",
        "response-framing": "response-invalid",
        "session-close": "operation-incomplete"
    },
    "project": {
        "request-validated": "operation-incomplete",
        "engine-initialization": "operation-incomplete",
        "fresh-open": "operation-incomplete",
        "fresh-version": "version-mismatch",
        "fresh-manifest-read": "operation-incomplete",
        "fresh-structural-read": "structural-read-failed",
        "fresh-structural-stability": "structural-read-changed",
        "fresh-structural-bind": "structural-binding-failed",
        "fresh-anchor-crosscheck": "target-crosscheck-failed",
        "fresh-manifest-equality": "manifest-changed",
        "fresh-original-integrity": "input-integrity-failed",
        "fresh-refusal-policy": "refusal-policy-failed",
        "response-framing": "response-invalid",
        "session-close": "operation-incomplete"
    }
}
ENGINE_IDENTITY = {
    "sourceCommit": "ceb5cde9dfc767a6ecc4726e06456f15b1249213",
    "sourceArchiveSha256": "dc787abb3b735a6b82ad4e0e1c4d0cc0887f237a7104b2dc1a406dec55d49515",
    "patchSha256": "8e717fa74b0803ecabac972706926cb4dca2b1929ffb450fe4d8ca97c6565a55",
    "profile": "upstream-release-profiled-aot-sdk10.0.301-workload10.0.300",
    "sdkVersion": "10.0.301", "workloadSet": "10.0.300", "artifactCount": 227,
}
LIBRARIES = {
    "lib/x86_64-linux-gnu/libc.so.6", "lib/x86_64-linux-gnu/libdl.so.2",
    "lib/x86_64-linux-gnu/libm.so.6", "lib/x86_64-linux-gnu/libstdc++.so.6",
    "lib/x86_64-linux-gnu/libgcc_s.so.1", "lib/x86_64-linux-gnu/libpthread.so.0",
    "lib64/ld-linux-x86-64.so.2",
}
CANDIDATE_CAPABILITY = "literal-candidate-v1"
CANDIDATE_ASSETS = {
    "candidate.mjs", "candidate-protocol.mjs", "literal-engine.mjs",
    "live-session-proof/bindings.mjs", "live-session-proof/controls.mjs",
}

# Linux x86-64 only. Socket, fork, vfork, ptrace, mount, bpf, io_uring,
# process_vm_*, pidfd_getfd and filesystem-mutating syscalls are absent.
ALLOWED_SYSCALLS = (
    0, 1, 3, 5, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 19, 20, 21,
    24, 25, 28, 32, 33, 35, 39, 59, 60, 61, 63, 72, 79, 89, 97, 102,
    104, 107, 108, 110, 111, 118, 120, 131, 143, 145, 157, 158, 160, 186, 202,
    204, 217, 218, 219, 228, 230, 231, 232, 233, 234, 262, 267, 270,
    271, 273, 281, 290, 291, 292, 293, 302, 318, 332, 334, 436, 439,
)


def seccomp_filter():
    """Only same-process glibc pthread clone is allowed, never a process clone."""
    allow, deny = 0x7FFF0000, 0x00050001
    instructions = [
        (0x20, 0, 0, 4),
        (0x15, 1, 0, 0xC000003E),
        (0x06, 0, 0, 0x80000000),
        (0x20, 0, 0, 0),
        # clone3 has an indirect argument structure; refuse it with ENOSYS so
        # glibc can use the independently constrained clone syscall instead.
        (0x15, 0, 1, 435),
        (0x06, 0, 0, 0x00050026),
        (0x15, 0, 6, 56),
        (0x20, 0, 0, 20),  # clone flags, high word must be zero.
        (0x15, 0, 3, 0),
        (0x20, 0, 0, 16),
        (0x15, 0, 1, 0x003D0F00),
        (0x06, 0, 0, allow),
        (0x06, 0, 0, deny),
        (0x15, 0, 4, 257),
        (0x20, 0, 0, 32),  # openat flags.
        (0x45, 1, 0, os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND | (os.O_TMPFILE & ~os.O_DIRECTORY)),
        (0x06, 0, 0, allow),
        (0x06, 0, 0, deny),
    ]
    for number in ALLOWED_SYSCALLS:
        instructions.extend(((0x15, 0, 1, number), (0x06, 0, 0, allow)))
    instructions.append((0x06, 0, 0, deny))
    return b"".join(struct.pack("<HBBI", *row) for row in instructions)


def invocation(bundle, program, filter_descriptor):
    if program not in ("project", "probe", "candidate") or ((program == "candidate") != (bundle.get("capability") == CANDIDATE_CAPABILITY)):
        raise ValueError("unsupported_program")
    libraries = sorted(
        entry for entry in bundle["paths"]
        if entry.startswith("lib/") or entry.startswith("lib64/")
    )
    mounts = []
    for path in libraries:
        mounts.extend(("--ro-bind", str(bundle["directory"] / path), "/" + path))
    for source, target in (
        ("node/bin/node", "/node"),
        ("runtime", "/runtime"),
        ("bootstrap", "/bootstrap"),
        (program + ".mjs", "/entry.mjs"),
        ("protocol.mjs", "/protocol.mjs"),
        ("bindings.mjs", "/bindings.mjs"),
        ("package.json", "/package.json"),
        ("manifest.json", "/manifest.json"),
    ):
        mounts.extend(("--ro-bind", str(bundle["directory"] / source), target))
    if program == "candidate":
        for path in sorted(CANDIDATE_ASSETS - {"candidate.mjs"}):
            mounts.extend(("--ro-bind", str(bundle["directory"] / path), "/" + path))
    return [
        "/usr/bin/prlimit", "--cpu=15:15", "--as=17179869184:17179869184",
        "--core=0:0", "--fsize=0:0", "--nofile=64:64", "--",
        "/usr/bin/bwrap", "--unshare-all", "--unshare-user", "--unshare-cgroup",
        "--die-with-parent", "--new-session", "--disable-userns", "--assert-userns-disabled",
        "--cap-drop", "ALL", "--clearenv", "--setenv", "LANG", "C.UTF-8",
        "--setenv", "LC_ALL", "C.UTF-8", "--setenv", "UV_THREADPOOL_SIZE", "1",
        "--hostname", "docx-runtime", *mounts,
        "--proc", "/proc", "--remount-ro", "/proc", "--dev", "/dev",
        "--remount-ro", "/", "--chdir", "/", "--seccomp", str(filter_descriptor),
        "/bootstrap",
    ]
