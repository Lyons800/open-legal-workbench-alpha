import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recoveryArguments } from './self-host-recovery.mjs';

test('recovery entry accepts explicit artifact/report paths and no database override', () => {
  assert.deepEqual(
    recoveryArguments(['--bundle', '/owned/release', '--report', '/owned/report.json']),
    {
      bundle: '/owned/release',
      report: '/owned/report.json',
    },
  );
  for (const args of [
    [],
    ['--bundle', 'relative', '--report', '/owned/report.json'],
    ['--bundle', '/owned/release', '--report', 'relative'],
    ['--database', 'postgresql://localhost/development', '--report', '/owned/report.json'],
    ['--bundle', '/owned/release', '--report', '/owned/report.json', '--clean'],
  ])
    assert.throws(() => recoveryArguments(args));
});
