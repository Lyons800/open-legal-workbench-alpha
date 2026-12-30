import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  bindingParserInvocation,
  parserInvocation,
  parserProfile,
  parserSeccompFilter,
  parserSetupDiagnostic,
  PARSER_DIAGNOSTIC_STAGES,
  PARSER_DIAGNOSTIC_REASONS,
} from './parser-sandbox.js';

test('firm workers require the isolated profile; development fallback is never implicit', () => {
  assert.throws(() => parserProfile({}, false));
  assert.throws(() => parserProfile({}, true));
  assert.throws(() => parserProfile({ LEGAL_PARSER_PROFILE: 'development-subprocess-v1' }, false));
  assert.throws(() => parserProfile({ LEGAL_PARSER_PROFILE: 'unknown' }, true));
  assert.equal(
    parserProfile({ LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1' }, false),
    'linux-bubblewrap-v1',
  );
  assert.equal(
    parserProfile({ LEGAL_PARSER_PROFILE: 'development-subprocess-v1' }, true),
    'development-subprocess-v1',
  );
});

test('binding inspection has fixed mounts and canonical numeric arguments, never an executable selector', () => {
  const invocation = bindingParserInvocation(
    'linux-bubblewrap-v1',
    '/owned/inspect_binding.py',
    '/owned/extract.py',
    0,
    5,
  );
  assert.deepEqual(invocation.arguments.slice(-6), [
    '-I',
    '-B',
    '/bootstrap.py',
    'inspect-binding',
    '0',
    '5',
  ]);
  assert.ok(invocation.arguments.includes('/extract.py'));
  assert.ok(invocation.arguments.includes('/owned/extract.py'));
  assert.ok(invocation.arguments.includes('--unshare-all'));
  assert.ok(invocation.filter);
  assert.deepEqual(
    bindingParserInvocation(
      'development-subprocess-v1',
      '/owned/inspect_binding.py',
      '/owned/extract.py',
      0,
      5,
    ),
    {
      command: '/usr/bin/python3',
      arguments: ['-I', '-B', '/owned/inspect_binding.py', '0', '5'],
    },
  );
  for (const [start, end] of [
    [-1, 5],
    [0.5, 5],
    [0, Number.NaN],
    [5, 5],
    [0, 2_097_153],
  ])
    assert.throws(() =>
      bindingParserInvocation(
        'linux-bubblewrap-v1',
        '/owned/parser.py',
        '/owned/extract.py',
        start!,
        end!,
      ),
    );
  assert.throws(() =>
    parserInvocation('linux-bubblewrap-v1', '/owned/parser.py', 'inspect-binding'),
  );
});

test('the fixed policy has no worker directory, network, secret or command configuration', () => {
  const invocation = parserInvocation('linux-bubblewrap-v1', '/owned/extract.py', 'text/plain');
  assert.equal(invocation.command, '/usr/bin/prlimit');
  assert.ok(invocation.arguments.includes('--unshare-user'));
  assert.ok(invocation.arguments.includes('--unshare-all'));
  assert.ok(invocation.arguments.includes('--disable-userns'));
  assert.ok(invocation.arguments.includes('--clearenv'));
  assert.ok(invocation.arguments.includes('--seccomp'));
  assert.deepEqual(invocation.arguments.slice(-4), ['-I', '-B', '/bootstrap.py', 'text/plain']);
  assert.ok(invocation.arguments.includes('/parser.py'));
  assert.ok(
    invocation.arguments.some((argument) =>
      argument.endsWith('/services/documents/isolated_bootstrap.py'),
    ),
  );
  assert.ok(!invocation.arguments.includes('--share-net'));
  assert.ok(!invocation.arguments.includes('--bind'));
  assert.equal(parserSeccompFilter().byteLength % 8, 0);
});

test('the fixed container policy has no procfs exposure and retains native syscall and resource confinement', () => {
  const native = parserInvocation('linux-bubblewrap-v1', '/owned/extract.py', 'text/plain');
  const container = parserInvocation(
    'linux-container-bubblewrap-v1',
    '/owned/extract.py',
    'text/plain',
  );
  assert.equal(
    parserProfile({ LEGAL_PARSER_PROFILE: 'linux-container-bubblewrap-v1' }, false),
    'linux-container-bubblewrap-v1',
  );
  assert.equal(container.command, native.command);
  assert.deepEqual(container.arguments.slice(0, 7), native.arguments.slice(0, 7));
  assert.deepEqual(container.filter, native.filter);
  for (const argument of [
    '--unshare-all',
    '--unshare-user',
    '--unshare-cgroup',
    '--cap-drop',
    'ALL',
    '--clearenv',
    '--new-session',
    '--seccomp',
    '/proc',
  ])
    assert.ok(container.arguments.includes(argument));
  for (const argument of [
    '--proc',
    '--disable-userns',
    '--assert-userns-disabled',
    '/bootstrap.py',
    '--share-net',
  ])
    assert.ok(!container.arguments.includes(argument));
  assert.ok(container.arguments.includes('/opt/container/bin/parser-bootstrap'));
  const proc = container.arguments.indexOf('--dir');
  assert.equal(container.arguments[proc + 1], '/proc');
  assert.equal(container.arguments.at(-3), '/bootstrap');
  assert.match(container.arguments.at(-2)!, /^\/usr\/bin\/python3\.(?:12|13)$/);
  assert.equal(container.arguments.at(-1), 'text/plain');
  assert.deepEqual(
    bindingParserInvocation(
      'linux-container-bubblewrap-v1',
      '/owned/inspect.py',
      '/owned/extract.py',
      0,
      5,
      '/owned/test-bootstrap',
    ).filter,
    native.filter,
  );
  assert.ok(
    parserInvocation(
      'linux-container-bubblewrap-v1',
      '/owned/extract.py',
      'text/plain',
      '/owned/test-bootstrap',
    ).arguments.includes('/owned/test-bootstrap'),
  );
});

test('sandbox setup diagnostics retain only bounded fixed stages and reasons, never private stderr', () => {
  const secret = 'SYNTHETIC_PRIVATE_PATH_AND_CONTENT';
  for (const [line, stage, reason] of [
    ['Creating new namespace failed: Operation not permitted', 'namespace', 'permission-denied'],
    ['setting up uid map: Permission denied', 'identity-map', 'permission-denied'],
    ['loopback: Failed RTM_NEWLINK: Operation not permitted', 'network', 'permission-denied'],
    ['Failed to make / slave: Invalid argument', 'root-propagation', 'invalid-argument'],
    ['Failed to mount tmpfs: Permission denied', 'tmpfs-mount', 'permission-denied'],
    ["Can't mount proc on /newroot/proc: Permission denied", 'proc-mount', 'permission-denied'],
    [
      "Can't mount devpts on /newroot/dev/pts: Operation not permitted",
      'devpts-mount',
      'permission-denied',
    ],
    ['Unable to mount source on destination: Permission denied', 'bind-mount', 'permission-denied'],
    ['Unable to remount destination: Read-only file system', 'remount', 'read-only'],
    ['pivot_root: Invalid argument', 'pivot-root', 'invalid-argument'],
    ['umount old root: Permission denied', 'oldroot-detach', 'permission-denied'],
    ["Can't find source path /private: No such file or directory", 'filesystem', 'not-found'],
    ['seccomp: Invalid argument', 'seccomp', 'invalid-argument'],
    ['execvp /private: No such file or directory', 'execution', 'not-found'],
  ]) {
    const result = parserSetupDiagnostic(Buffer.from(`bwrap: ${line} ${secret}\n`));
    assert.deepEqual(result, { stage, reason });
    assert.ok(!JSON.stringify(result).includes(secret));
    assert.ok(Object.isFrozen(result));
    assert.ok(PARSER_DIAGNOSTIC_STAGES.some((entry) => entry === result.stage));
    assert.ok(PARSER_DIAGNOSTIC_REASONS.some((entry) => entry === result.reason));
  }
  assert.deepEqual(
    parserSetupDiagnostic(Buffer.from('legal-parser-container-bootstrap: unavailable\n')),
    { stage: 'bootstrap', reason: 'refused' },
  );
  for (const bytes of [Buffer.from(secret), Buffer.from([0xff]), Buffer.from(`bwrap: ${secret}`)])
    assert.deepEqual(parserSetupDiagnostic(bytes), { stage: 'unknown', reason: 'unknown' });
  assert.deepEqual(parserSetupDiagnostic(Buffer.alloc(4097, 120)), {
    stage: 'unknown',
    reason: 'output-limit',
  });
});
