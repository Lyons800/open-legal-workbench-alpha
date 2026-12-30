# SPDX-License-Identifier: Apache-2.0
# Adapted from the exact Moby source identified in policy.json and NOTICE.
# This profile grants namespace-local setup; outer capabilities remain empty.
abi <abi/4.0>,
#include <tunables/global>

profile legal-workbench-container-v1 flags=(attach_disconnected,mediate_deleted) {
  network,
  network unix,
  deny network alg,
  deny network vsock,
  capability,
  file,
  userns,

  signal (receive) peer=unconfined,
  signal (receive) peer=runc,
  signal (receive) peer=crun,
  signal (receive) peer=dockerd,
  signal (send,receive) peer=legal-workbench-container-v1,

  # Fixed Bubblewrap filesystems. Scalar syscall flags are additionally bounded
  # by seccomp; filesystem permissions alone never grant host capabilities.
  mount fstype=tmpfs options=(rw,nosuid,nodev),
  mount fstype=devpts options=(rw,nosuid,noexec),
  mount options=(rw,silent,bind),
  mount options=(rw,silent,rbind),
  mount options=(rw,silent,rslave),
  mount options=(rw,silent,rprivate),
  remount options in (ro,rw,silent,bind,remount,nosuid,nodev,noexec,noatime,nodiratime,relatime,strictatime) /**,
  pivot_root,
  umount,

  deny @{PROC}/* w,
  deny @{PROC}/{[^1-9/],[^1-9/][^0-9/],[^1-9s/][^0-9y/][^0-9s/],[^1-9/][^0-9/][^0-9/][^0-9/]*}/** w,
  deny @{PROC}/sys/[^k]** w,
  deny @{PROC}/sys/kernel/{?,??,[^s][^h][^m]**} w,
  deny @{PROC}/sysrq-trigger rwklx,
  deny @{PROC}/kcore rwklx,
  deny /sys/[^f]*/** wklx,
  deny /sys/f[^s]*/** wklx,
  deny /sys/fs/[^c]*/** wklx,
  deny /sys/fs/c[^g]*/** wklx,
  deny /sys/fs/cg[^r]*/** wklx,
  deny /sys/firmware/** rwklx,
  deny /sys/devices/virtual/powercap/** rwklx,
  deny /sys/kernel/security/** rwklx,
  ptrace (trace,tracedby,read,readby) peer=legal-workbench-container-v1,
}
