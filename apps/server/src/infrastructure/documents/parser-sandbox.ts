import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const bootstrapPath = fileURLToPath(
  new URL('../../../../../services/documents/isolated_bootstrap.py', import.meta.url),
);

/** An OS adapter profile, never a user-supplied command, executable or mount list. */
export type ParserProfile =
  'development-subprocess-v1' | 'linux-bubblewrap-v1' | 'linux-container-bubblewrap-v1';

export function parserProfile(
  environment: Readonly<Record<string, string | undefined>>,
  development: boolean,
): ParserProfile {
  const profile = environment.LEGAL_PARSER_PROFILE;
  if (profile === 'linux-bubblewrap-v1' || profile === 'linux-container-bubblewrap-v1')
    return profile;
  if (development && profile === 'development-subprocess-v1') return profile;
  throw new Error('An explicit supported parser isolation profile is required.');
}

/** Linux x86-64 syscall numbers, not libc identifiers. Unknown calls return EPERM. */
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
} as const;

export function parserSeccompFilter(): Buffer {
  const instructions: Array<readonly [number, number, number, number]> = [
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
      [0x15, 0, 1, number] as const,
      [0x06, 0, 0, 0x7fff0000] as const, // SECCOMP_RET_ALLOW.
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

export interface ParserInvocation {
  readonly command: string;
  readonly arguments: readonly string[];
  readonly filter?: Buffer;
}

/** Internal runner policy. Production always supplies the owned extract.py path. */
export function parserInvocation(
  profile: ParserProfile,
  parserPath: string,
  mediaType: string,
  containerBootstrapPath?: string,
): ParserInvocation {
  if (
    ![
      'text/plain',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ].includes(mediaType)
  )
    throw new Error('The parser operation is unavailable.');
  return fixedInvocation(profile, parserPath, [mediaType], undefined, containerBootstrapPath);
}

/** Fixed read-only binding operation. Only numeric byte offsets cross this argument boundary. */
export function bindingParserInvocation(
  profile: ParserProfile,
  parserPath: string,
  extractorPath: string,
  startByte: number,
  endByte: number,
  containerBootstrapPath?: string,
): ParserInvocation {
  if (
    !Number.isSafeInteger(startByte) ||
    !Number.isSafeInteger(endByte) ||
    startByte < 0 ||
    endByte <= startByte ||
    endByte > 2 * 1024 * 1024
  )
    throw new Error('The parser operation is unavailable.');
  return fixedInvocation(
    profile,
    parserPath,
    [String(startByte), String(endByte)],
    extractorPath,
    containerBootstrapPath,
  );
}

function fixedInvocation(
  profile: ParserProfile,
  parserPath: string,
  operationArguments: readonly string[],
  extractorPath?: string,
  containerBootstrapPath = '/opt/container/bin/parser-bootstrap',
): ParserInvocation {
  if (profile === 'development-subprocess-v1')
    return {
      command: '/usr/bin/python3',
      arguments: ['-I', '-B', parserPath, ...operationArguments],
    };
  if (profile !== 'linux-bubblewrap-v1' && profile !== 'linux-container-bubblewrap-v1')
    throw new Error('The parser profile is unavailable.');
  if (process.platform !== 'linux' || process.arch !== 'x64')
    throw new Error('The parser sandbox platform is unavailable.');
  const python = realpathSync('/usr/bin/python3');
  const version = /^\/usr\/bin\/python(3\.(?:12|13))$/.exec(python)?.[1];
  if (!version) throw new Error('The parser sandbox runtime is unavailable.');
  const mounts = [
    python,
    `/usr/lib/python${version}`,
    '/lib/x86_64-linux-gnu/libc.so.6',
    '/lib/x86_64-linux-gnu/libm.so.6',
    '/lib/x86_64-linux-gnu/libz.so.1',
    '/lib/x86_64-linux-gnu/libexpat.so.1',
    '/lib64/ld-linux-x86-64.so.2',
  ];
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
      // Docker keeps /proc/sys read-only. Its distinct profile relies on the inherited
      // inner seccomp filter to deny clone/clone3/unshare/setns after trusted setup.
      ...(profile === 'linux-bubblewrap-v1'
        ? ['--disable-userns', '--assert-userns-disabled']
        : []),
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
      'document-parser',
      ...mounts.flatMap((path) => ['--ro-bind', path, path]),
      ...(profile === 'linux-bubblewrap-v1'
        ? ['--ro-bind', bootstrapPath, '/bootstrap.py']
        : ['--ro-bind', containerBootstrapPath, '/bootstrap']),
      '--ro-bind',
      parserPath,
      '/parser.py',
      ...(extractorPath ? ['--ro-bind', extractorPath, '/extract.py'] : []),
      ...(profile === 'linux-bubblewrap-v1'
        ? ['--proc', '/proc', '--remount-ro', '/proc']
        : ['--dir', '/proc']),
      '--dev',
      '/dev',
      '--remount-ro',
      '/',
      '--chdir',
      '/',
      '--seccomp',
      '3',
      ...(profile === 'linux-bubblewrap-v1'
        ? [python, '-I', '-B', '/bootstrap.py']
        : ['/bootstrap', python]),
      ...(extractorPath ? ['inspect-binding'] : []),
      ...operationArguments,
    ],
    filter: parserSeccompFilter(),
  };
}

export const PARSER_DIAGNOSTIC_STAGES = [
  'invocation',
  'launcher',
  'namespace',
  'identity-map',
  'network',
  'root-propagation',
  'tmpfs-mount',
  'proc-mount',
  'devpts-mount',
  'bind-mount',
  'remount',
  'pivot-root',
  'oldroot-detach',
  'filesystem',
  'seccomp',
  'execution',
  'bootstrap',
  'parser',
  'protocol',
  'unknown',
] as const;
export const PARSER_DIAGNOSTIC_REASONS = [
  'permission-denied',
  'read-only',
  'not-found',
  'invalid-argument',
  'resource-limit',
  'timeout',
  'output-limit',
  'refused',
  'unknown',
] as const;
export interface ParserDiagnostic {
  readonly stage: (typeof PARSER_DIAGNOSTIC_STAGES)[number];
  readonly reason: (typeof PARSER_DIAGNOSTIC_REASONS)[number];
}

/** Collapse bounded, untrusted diagnostics to fixed categories. Never retain their raw text. */
export function parserSetupDiagnostic(bytes: Uint8Array): Readonly<ParserDiagnostic> {
  if (bytes.byteLength > 4096) return Object.freeze({ stage: 'unknown', reason: 'output-limit' });
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return Object.freeze({ stage: 'unknown', reason: 'unknown' });
  }
  if (
    text === 'legal-parser-bootstrap: unavailable\n' ||
    text === 'legal-parser-container-bootstrap: unavailable\n'
  )
    return Object.freeze({ stage: 'bootstrap', reason: 'refused' });
  const prefixLine = text.split('\n').find((line) => line.startsWith('bwrap: '));
  if (!prefixLine) return Object.freeze({ stage: 'unknown', reason: 'unknown' });
  const stages: ReadonlyArray<readonly [ParserDiagnostic['stage'], RegExp]> = [
    [
      'namespace',
      /^bwrap: (?:Creating new namespace failed|No permissions to create a new namespace|unshare (?:user|pid) ns|Cannot create new cgroup namespace|stat on \/proc\/self\/ns\/cgroup failed)/u,
    ],
    [
      'identity-map',
      /^bwrap: (?:setting up (?:uid|gid) map|error writing to setgroups|unable to switch to (?:uid|gid))/u,
    ],
    ['network', /^bwrap: loopback:/u],
    ['root-propagation', /^bwrap: Failed to make (?:\/ slave|old root rprivate)/u],
    ['tmpfs-mount', /^bwrap: (?:Failed to mount tmpfs|Can't mount tmpfs)/u],
    ['proc-mount', /^bwrap: (?:Can't mount proc|mounting proc)/u],
    ['devpts-mount', /^bwrap: Can't mount devpts/u],
    [
      'remount',
      /(?:^bwrap: Can't remount readonly|Unable to remount destination|Unable to apply mount flags)/u,
    ],
    ['bind-mount', /(?:^bwrap: setting up newroot bind|Unable to mount source on destination)/u],
    ['pivot-root', /^bwrap: pivot_root/u],
    ['oldroot-detach', /^bwrap: (?:unmount|umount) old root/u],
    ['seccomp', /^bwrap: (?:seccomp|prctl\(PR_SET_NO_NEW_PRIVS\))/u],
    ['execution', /^bwrap: (?:execvp|Can't exec)/u],
    [
      'filesystem',
      /^bwrap: (?:Can't (?:find|open|create|mkdir|reopen|stat|access|write|get type)|Creating (?:newroot|oldroot|proc) failed)/u,
    ],
  ];
  const stage = stages.find(([, pattern]) => pattern.test(prefixLine))?.[0] ?? 'unknown';
  const reason: ParserDiagnostic['reason'] = /(?:Permission denied|Operation not permitted)/u.test(
    prefixLine,
  )
    ? 'permission-denied'
    : /Read-only file system/u.test(prefixLine)
      ? 'read-only'
      : /No such file or directory/u.test(prefixLine)
        ? 'not-found'
        : /Invalid argument/u.test(prefixLine)
          ? 'invalid-argument'
          : /(?:No space left on device|Cannot allocate memory|Resource temporarily unavailable|Limit exceeded)/u.test(
                prefixLine,
              )
            ? 'resource-limit'
            : 'unknown';
  return Object.freeze({ stage, reason });
}
