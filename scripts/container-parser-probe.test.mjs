import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
  containerParserChecks,
  evaluateParserFilter,
  sandboxStatusPid,
  parseOwnedProcessIdentity,
  BoundedProbeOutput,
  withProbeDeadline,
  containerProbeFailureSummary,
} from './container-parser-probe.mjs';

const security = new URL('../ops/self-host/container/security/', import.meta.url);
const json = async (name) => JSON.parse(await readFile(new URL(name, security), 'utf8'));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('the container syscall policy preserves its immutable upstream identity and all original syscall gates', async () => {
  const metadata = await json('policy.json');
  const baseline = await readFile(new URL('seccomp-baseline.json', security));
  const profile = await readFile(new URL('seccomp.json', security));
  assert.equal(sha256(baseline), metadata.upstream.sha256);
  assert.equal(sha256(profile), metadata.profile.sha256);
  assert.equal(
    sha256(await readFile(new URL('apparmor.profile', security))),
    metadata.apparmor.sha256,
  );
  assert.equal(metadata.upstream.commit, '4b8214fc4971e06172938a1f1554ccff6647ee80');
  assert.equal(metadata.apparmor.name, 'legal-workbench-container-v1');
  const original = JSON.parse(baseline);
  const derived = JSON.parse(profile);
  assert.deepEqual(derived.syscalls.slice(0, original.syscalls.length), original.syscalls);
  assert.equal(derived.defaultAction, 'SCMP_ACT_ERRNO');
  assert.deepEqual(derived.archMap, [{ architecture: 'SCMP_ARCH_X86_64', subArchitectures: [] }]);
  const additions = derived.syscalls.slice(original.syscalls.length);
  assert.match(additions[0].comment, /Open Legal Workbench contributors modified the Moby/);
  assert.ok(additions.every((entry) => entry.action === 'SCMP_ACT_ALLOW'));
  assert.deepEqual([...new Set(additions.flatMap((entry) => entry.names))].sort(), [
    'clone',
    'mount',
    'pivot_root',
    'sethostname',
    'umount2',
    'unshare',
  ]);
  assert.deepEqual(additions.find((entry) => entry.names.includes('clone')).args, [
    { index: 0, value: 0x7e020011, op: 'SCMP_CMP_EQ' },
  ]);
  assert.deepEqual(additions.find((entry) => entry.names.includes('unshare')).args, [
    { index: 0, value: 0x10000000, op: 'SCMP_CMP_EQ' },
  ]);
  assert.ok(
    !additions.some(
      (entry) =>
        entry.names.includes('mount') &&
        entry.args?.some(
          (argument) =>
            argument.index === 3 && argument.op === 'SCMP_CMP_EQ' && argument.value === 14,
        ),
    ),
  );
  const activeMountRules = derived.syscalls.filter(
    (entry) =>
      entry.action === 'SCMP_ACT_ALLOW' &&
      entry.names.includes('mount') &&
      !entry.includes?.caps?.length,
  );
  const permitsMount = (flags) =>
    activeMountRules.some((entry) =>
      (entry.args ?? []).every((argument) => {
        assert.equal(argument.index, 3);
        if (argument.op === 'SCMP_CMP_EQ') return BigInt(flags) === BigInt(argument.value);
        assert.equal(argument.op, 'SCMP_CMP_MASKED_EQ');
        return (BigInt(flags) & BigInt(argument.value)) === BigInt(argument.valueTwo);
      }),
    );
  assert.equal(permitsMount(14), false);
  assert.equal(permitsMount(6), true);
  assert.equal(permitsMount(10), true);
  const appArmor = await readFile(new URL('apparmor.profile', security), 'utf8');
  assert.ok(!/mount\s+fstype\s*=\s*proc(?:\s|,)/u.test(appArmor));
  assert.ok(appArmor.includes('mount fstype=tmpfs'));
  assert.ok(appArmor.includes('mount fstype=devpts'));
  for (const rule of additions.filter((entry) => entry.names.includes('mount'))) {
    assert.equal(rule.args.length, 1);
    assert.equal(rule.args[0].index, 3);
    assert.ok(['SCMP_CMP_EQ', 'SCMP_CMP_MASKED_EQ'].includes(rule.args[0].op));
  }
});

test('fixed parser BPF actually denies every process and namespace syscall including clone3', async () => {
  const { parserSeccompFilter } =
    await import('../apps/server/dist/infrastructure/documents/parser-sandbox.js');
  const filter = parserSeccompFilter();
  for (const number of [56, 57, 58, 272, 308, 435])
    assert.equal(evaluateParserFilter(filter, number), 0x00050001);
  assert.equal(evaluateParserFilter(filter, 0), 0x7fff0000);
  assert.equal(evaluateParserFilter(filter, 257, [0, 0, 0]), 0x7fff0000);
  assert.equal(evaluateParserFilter(filter, 257, [0, 0, 1]), 0x00050001);
  assert.ok(containerParserChecks.includes('clone3-denied-by-inherited-fixed-filter'));
});

test('namespace attestation accepts only bounded owned child PID records and live kernel process identities', () => {
  assert.equal(sandboxStatusPid('{"child-pid":123,"user-namespace":456}'), 123);
  for (const line of [
    '{}',
    'null',
    '[]',
    '{"child-pid":"123"}',
    '{"child-pid":0}',
    '{"child-pid":4194305}',
    '{"child-pid":1.5}',
    'x'.repeat(4097),
  ])
    assert.throws(() => sandboxStatusPid(line));
  const fields = ['S', '10', ...Array(17).fill('0'), '12345'];
  const value = `12 (owned (fixture)) ${fields.join(' ')} `;
  assert.deepEqual(parseOwnedProcessIdentity(12, value), { pid: 12, parent: 10, started: '12345' });
  assert.throws(() => parseOwnedProcessIdentity(13, value));
  assert.throws(() => parseOwnedProcessIdentity(12, value.replace(') S ', ') Z ')));
  assert.throws(() => parseOwnedProcessIdentity(12, value.replace(') S 10 ', ') S SECRET ')));
  assert.throws(() => parseOwnedProcessIdentity(12, value.replace('12345', 'SECRET')));
  assert.ok(
    containerParserChecks.includes('final-python-seven-kernel-namespaces-and-inherited-filter'),
  );
  assert.ok(containerParserChecks.includes('procless-environment-files-network-descriptors'));
});

test('probe helpers may be imported from a stdin module without launching the container-only executable', async () => {
  const result = await promisify(execFile)(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `await import(${JSON.stringify(new URL('./container-parser-probe.mjs', import.meta.url).href)});process.stdout.write('loaded');`,
    ],
    { timeout: 5000, maxBuffer: 2048 },
  );
  assert.equal(result.stdout, 'loaded');
  assert.equal(result.stderr, '');
});

test('probe output budgets reject before retaining oversized bytes and permanently discard later chunks', () => {
  const output = new BoundedProbeOutput(8);
  assert.equal(output.append(Buffer.from('READY')), true);
  assert.equal(output.bytes, 5);
  assert.equal(output.append(Buffer.alloc(1000000, 120)), false);
  for (let attempt = 0; attempt < 20; attempt++)
    assert.equal(output.append(Buffer.alloc(8192, 120)), false);
  assert.equal(output.bytes, 5);
  assert.equal(output.text, 'READY');
  const unicode = new BoundedProbeOutput(4);
  assert.equal(unicode.append(Buffer.from('😀')), true);
  assert.equal(unicode.append(Buffer.from('x')), false);
  assert.equal(unicode.bytes, 4);
});

test('attestation deadline rejects a nonclosing process independently of unsuccessful termination', async () => {
  let attempted = 0;
  await assert.rejects(
    withProbeDeadline(new Promise(() => {}), 10, () => {
      attempted++;
      throw new Error('Cannot terminate fixture');
    }),
    /attestation refused/,
  );
  assert.equal(attempted, 1);
  assert.equal(
    await withProbeDeadline(Promise.resolve('closed'), 100, () => {
      attempted++;
    }),
    'closed',
  );
  assert.equal(attempted, 1);
});

test('probe failures preserve only exact fixed phase and reason codes, never process diagnostics', () => {
  assert.deepEqual(
    containerProbeFailureSummary(
      '{"status":"unavailable","diagnostic":{"stage":"attestation-ready","reason":"timeout"}}',
    ),
    { stage: 'attestation-ready', reason: 'timeout' },
  );
  for (const diagnostic of [
    { stage: 'attestation-ready SECRET', reason: 'timeout' },
    { stage: 'attestation-ready', reason: 'SECRET' },
    { stage: 'attestation-ready', reason: 'timeout', private: 'SECRET' },
  ])
    assert.equal(
      containerProbeFailureSummary(JSON.stringify({ status: 'unavailable', diagnostic })),
      undefined,
    );
  for (const text of [
    'SECRET',
    'null',
    '[]',
    'x'.repeat(5000),
    JSON.stringify({
      status: 'unavailable',
      diagnostic: { stage: 'unknown', reason: 'unknown' },
      private: 'SECRET',
    }),
  ])
    assert.equal(containerProbeFailureSummary(text), undefined);
});
