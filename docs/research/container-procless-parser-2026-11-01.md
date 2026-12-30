# Proc-less container parser research

Checked 1 November 2026. This extends the [container research](container-release-2026-10-31.md) and
informs [ADR 0049](../decisions/0049-procless-container-parser.md).

## Measured boundary

The exact image at `8985a66c3afc2eb3e6d744eaa2fb3a6ecd1bfcae` built successfully, transferred to
another fresh VM and passed actual migration and identity provisioning/linking. Its explicit parser
operator failed with `extraction/proc-mount/permission-denied`; bounded scoped kernel diagnostics
contained no AppArmor denial events. Earlier native, unit and source checks did not prove a nested
proc mount under Docker's protected system paths.

This is a specific observed failure. The kernel visibility explanation below is an inference from
the observed operation, Docker's mount configuration and primary source; an empty denial log alone
does not prove every AppArmor rule is correct.

## Primary sources and implications

- [Linux v6.11 mount namespace source](https://github.com/torvalds/linux/blob/v6.11/fs/namespace.c),
  `mount_too_revealing` / `mnt_already_visible`: inherited protected overmounts can prevent a new
  unprivileged proc mount. The
  [kernel procfs documentation](https://docs.kernel.org/filesystems/proc.html) describes visibility
  restrictions and a restricted `subset=pid` exception in newer kernels. Do not infer that every
  kernel supporting the older mount option also supports that exception.
- [Pinned Bubblewrap source](https://github.com/containers/bubblewrap/blob/2a76602a8c71f36c1527cf9fc3417d9149822e0c/bubblewrap.c):
  `--proc` uses a fixed proc mount, rather than caller-supplied proc mount data. Its owned status
  descriptor and final child setup can support a bounded parent-side test observation; those are
  test instrumentation, not runtime capabilities for document code.
- [Linux `close_range(2)`](https://man7.org/linux/man-pages/man2/close_range.2.html): the syscall
  closes an inclusive descriptor range without requiring procfs and is available since Linux 5.9. A
  checked raw call with flags zero avoids a user-space loop that trusts a lowered descriptor limit.
  Treat syscall refusal or absence as unavailable isolation, never permission to execute anyway.
- [Docker runtime controls](https://docs.docker.com/engine/containers/run/) and
  [seccomp documentation](https://docs.docker.com/engine/security/seccomp/): preserve
  masked/read-only system paths and empty outer capabilities. A successful package build does not
  establish that nested namespace/mount operations work under the actual runtime policy.

## Architectural conclusion

Use an empty parser `/proc` and an owned checked-close launcher. Keep Bubblewrap's namespaces,
read-only mounts, inner filter and limits. No proc bind, privileged container or new kernel-specific
proc exception is required. Build and bind the launcher as a container asset, leaving the verified
native runtime unchanged.

Verify final Python namespace/filter/capability state from its trusted parent's kernel view, with
bounded ownership and start-time checks. Independently verify inherited descriptor denial and
absence of proc access from untrusted Python. This replaces introspection unavailable in the new
parser filesystem; it does not weaken the proof to merely checking command arguments.

Actual success remains the final-head image and fresh-runner report. This design record does not
claim an accepted image, arbitrary host support or confidential installation readiness.
