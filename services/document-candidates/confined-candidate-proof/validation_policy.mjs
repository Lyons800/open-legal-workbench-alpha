// Original Apache-2.0 experiment. Separate fixed Python profile; no Node policy changes.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export const VALIDATION_PROFILE = 'linux-docx-python-candidate-v1';
export const MAX_VALIDATION_INPUT = 12 * 1024 * 1024;
export const MAX_VALIDATION_OUTPUT = 1024 * 1024;
export const VALIDATION_WALL_MS = 5000;
const source = new URL('./', import.meta.url);
const allowedSyscalls = {
  read: 0,
  write: 1,
  close: 3,
  fstat: 5,
  lseek: 8,
  mmap: 9,
  mprotect: 10,
  munmap: 11,
  brk: 12,
  rt_sigaction: 13,
  rt_sigprocmask: 14,
  rt_sigreturn: 15,
  ioctl: 16,
  pread64: 17,
  readv: 19,
  writev: 20,
  access: 21,
  sched_yield: 24,
  mremap: 25,
  madvise: 28,
  dup: 32,
  dup2: 33,
  nanosleep: 35,
  getpid: 39,
  execve: 59,
  exit: 60,
  wait4: 61,
  uname: 63,
  fcntl: 72,
  getcwd: 79,
  readlink: 89,
  getrlimit: 97,
  getuid: 102,
  getgid: 104,
  geteuid: 107,
  getegid: 108,
  getppid: 110,
  getpgrp: 111,
  getresuid: 118,
  getresgid: 120,
  sigaltstack: 131,
  prctl: 157,
  arch_prctl: 158,
  setrlimit: 160,
  gettid: 186,
  futex: 202,
  sched_getaffinity: 204,
  getdents64: 217,
  set_tid_address: 218,
  restart_syscall: 219,
  clock_gettime: 228,
  clock_nanosleep: 230,
  exit_group: 231,
  tgkill: 234,
  newfstatat: 262,
  readlinkat: 267,
  ppoll: 271,
  set_robust_list: 273,
  prlimit64: 302,
  getrandom: 318,
  statx: 332,
  rseq: 334,
  close_range: 436,
  faccessat2: 439,
};

export function validationSeccompFilter() {
  const instructions = [
    [0x20, 0, 0, 4], // Load seccomp_data.arch.
    [0x15, 1, 0, 0xc000003e], // AUDIT_ARCH_X86_64; reject other ABIs.
    [0x06, 0, 0, 0x80000000], // SECCOMP_RET_KILL_PROCESS.
    [0x20, 0, 0, 0], // Load seccomp_data.nr. x32 numbers are not allowed.
    [0x15, 0, 4, 257], // openat: permit read-only access; reject write/create flags.
    [0x20, 0, 0, 32], // seccomp_data.args[2] (flags).
    [0x45, 1, 0, 0x00400643], // WRONLY|RDWR|CREAT|TRUNC|APPEND|TMPFILE.
    [0x06, 0, 0, 0x7fff0000],
    [0x06, 0, 0, 0x00050001],
    ...Object.values(allowedSyscalls).flatMap((number) => [
      [0x15, 0, 1, number],
      [0x06, 0, 0, 0x7fff0000], // SECCOMP_RET_ALLOW.
    ]),
    [0x06, 0, 0, 0x00050001], // SECCOMP_RET_ERRNO | EPERM.
  ];
  const bytes = Buffer.alloc(instructions.length * 8);
  instructions.forEach(([code, yes, no, value], index) => {
    bytes.writeUInt16LE(code, index * 8);
    bytes[index * 8 + 2] = yes;
    bytes[index * 8 + 3] = no;
    bytes.writeUInt32LE(value, index * 8 + 4);
  });
  return bytes;
}

/** Internal fixed policy. No arbitrary executable, environment, scripts or mounts. */
export function validationInvocation(program = 'validate') {
  if (!['validate', 'prepare', 'probe'].includes(program)) throw new Error('unavailable');
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('unavailable');
  const python = realpathSync('/usr/bin/python3');
  const version = /^\/usr\/bin\/python(3\.(?:12|13))$/.exec(python)?.[1];
  if (!version) throw new Error('unavailable');
  const paths = [
    python,
    `/usr/lib/python${version}`,
    '/lib/x86_64-linux-gnu/libc.so.6',
    '/lib/x86_64-linux-gnu/libm.so.6',
    '/lib/x86_64-linux-gnu/libz.so.1',
    '/lib/x86_64-linux-gnu/libexpat.so.1',
    '/lib64/ld-linux-x86-64.so.2',
  ];
  const files = [
    ['./validation_bootstrap.py', '/bootstrap.py'],
    [
      './validation_worker.py',
      '/proof/document-candidates/confined-candidate-proof/validation_worker.py',
    ],
    ['./source_worker.py', '/proof/document-candidates/confined-candidate-proof/source_worker.py'],
    ['../../documents/extract.py', '/proof/documents/extract.py'],
    ['../../documents/inspect_binding.py', '/proof/documents/inspect_binding.py'],
    [
      '../saved-candidate-proof/validation.py',
      '/proof/document-candidates/saved-candidate-proof/validation.py',
    ],
    [
      '../saved-candidate-proof/declaration.py',
      '/proof/document-candidates/saved-candidate-proof/declaration.py',
    ],
    ['../structural-proof/opc.py', '/proof/document-candidates/structural-proof/opc.py'],
  ];
  if (program === 'probe')
    files.push([
      './validation_probe.py',
      '/proof/document-candidates/confined-candidate-proof/validation_probe.py',
    ]);
  return {
    command: '/usr/bin/prlimit',
    arguments: [
      '--cpu=3:3',
      '--as=268435456:268435456',
      '--core=0:0',
      '--fsize=0:0',
      '--nofile=32:32',
      '--',
      '/usr/bin/bwrap',
      '--unshare-all',
      '--unshare-user',
      '--unshare-cgroup',
      '--die-with-parent',
      '--new-session',
      '--disable-userns',
      '--assert-userns-disabled',
      '--cap-drop',
      'ALL',
      '--clearenv',
      '--setenv',
      'LANG',
      'C.UTF-8',
      '--setenv',
      'LC_ALL',
      'C.UTF-8',
      '--hostname',
      'docx-independent-validator',
      ...paths.flatMap((path) => ['--ro-bind', path, path]),
      ...files.flatMap(([path, target]) => [
        '--ro-bind',
        fileURLToPath(new URL(path, source)),
        target,
      ]),
      '--proc',
      '/proc',
      '--remount-ro',
      '/proc',
      '--dev',
      '/dev',
      '--remount-ro',
      '/',
      '--chdir',
      '/',
      '--seccomp',
      '3',
      python,
      '-I',
      '-B',
      '/bootstrap.py',
      program,
    ],
    filter: validationSeccompFilter(),
  };
}
