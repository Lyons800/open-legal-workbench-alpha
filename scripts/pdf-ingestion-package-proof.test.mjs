import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parsePdfPackageProofArguments } from './pdf-ingestion-package-proof.mjs';
const execute = promisify(execFile);
const valid = [
  '--bundle',
  '/owned/bundle',
  '--runtime',
  '/owned/capsule',
  '--configuration',
  'a'.repeat(64),
  '--report',
  '/owned/report.json',
];
test('package proof requires one explicit verified product and refuses source/fallback/output-inside-bundle modes', () => {
  assert.equal(parsePdfPackageProofArguments(valid).product.kind, 'verified-package');
  for (const args of [
    [],
    valid.slice(2),
    [...valid, '--source', '/workspace'],
    ['--bundle', 'relative', ...valid.slice(2)],
    [...valid.slice(0, -1), '/owned/bundle/report.json'],
    ['--bundle', '/owned/bundle', '--bundle', '/other', ...valid.slice(4)],
  ])
    assert.throws(() => parsePdfPackageProofArguments(args));
});
test('package proof import does not initialize a database, candidate or product module', async () => {
  const path = fileURLToPath(new URL('./pdf-ingestion-package-proof.mjs', import.meta.url));
  const result = await execute(
    process.execPath,
    ['--input-type=module', '-e', 'await import(' + JSON.stringify(path) + ');'],
    {
      env: { PATH: '/usr/bin:/bin' },
      timeout: 3000,
    },
  );
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
});
test('package loader refuses ancestor node_modules before any product loading', async () => {
  const { assertPackageDependencyIsolation } =
    await import('../apps/server/dist/test-support/pdf-proof-product.js');
  const root = await mkdtemp(join(tmpdir(), 'owned-package-origin-'));
  try {
    const bundle = join(root, 'bundle');
    await mkdir(bundle);
    await assertPackageDependencyIsolation(bundle);
    await mkdir(join(root, 'node_modules'));
    await assert.rejects(assertPackageDependencyIsolation(bundle), /origin refused/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
