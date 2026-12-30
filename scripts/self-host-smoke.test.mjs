import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runIsolatedSelfHostSmoke, runSelfHostSmoke, smokeArguments } from './self-host-smoke.mjs';

test('smoke accepts only an explicit canonical absolute bundle directory', () => {
  assert.deepEqual(smokeArguments(['--bundle', '/owned/release']), { directory: '/owned/release' });
  for (const args of [
    [],
    ['--bundle'],
    ['--bundle', 'relative'],
    ['--bundle', '/owned/../release'],
    ['--bundle', '/owned/release', '--database', 'arbitrary'],
    ['--database', '/owned/release'],
  ])
    assert.throws(() => smokeArguments(args), /configuration refused/u);
});

test('missing or tampered bundles fail before any database configuration or controller fixture is used', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-smoke-guard-'));
  try {
    await assert.rejects(
      runSelfHostSmoke({ directory: join(directory, 'absent') }),
      (error) => error.code === 'ENOENT',
    );
    await writeFile(join(directory, 'release-manifest.json'), '{}\n');
    await writeFile(join(directory, 'release-manifest.sha256'), `${'0'.repeat(64)}\n`);
    await assert.rejects(runSelfHostSmoke({ directory }), /inventory verification refused/u);
    await assert.rejects(
      runIsolatedSelfHostSmoke({ directory }),
      /inventory verification refused/u,
    );
    // A matching checksum alone is insufficient: required runtime shape/entrypoints still refuse.
    await writeFile(
      join(directory, 'release-manifest.sha256'),
      `${createHash('sha256').update('{}\n').digest('hex')}\n`,
    );
    await assert.rejects(runSelfHostSmoke({ directory }), /inventory verification refused/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
