import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { parsePdfStoreProofArguments, runPdfStoreProof } from './pdf-ingestion-store-proof.mjs';
const execute = promisify(execFile);
const valid = [
  '--runtime',
  '/owned/runtime',
  '--configuration',
  'a'.repeat(64),
  '--report',
  '/owned/report.json',
];
test('explicit PDF store proof accepts only closed native capability/report arguments', () => {
  assert.deepEqual(parsePdfStoreProofArguments(valid), {
    runtimeDirectory: '/owned/runtime',
    configurationSha256: 'a'.repeat(64),
    reportPath: '/owned/report.json',
  });
  for (const args of [
    [],
    valid.slice(0, 4),
    [...valid, '--skip', 'case'],
    ['--runtime', '/owned/runtime', '--runtime', '/other', '--report', '/owned/report.json'],
    ['--runtime', 'relative', '--configuration', 'a'.repeat(64), '--report', '/owned/report.json'],
    [
      '--runtime',
      '/owned/../runtime',
      '--configuration',
      'a'.repeat(64),
      '--report',
      '/owned/report.json',
    ],
    [
      '--runtime',
      '/owned/runtime',
      '--configuration',
      'A'.repeat(64),
      '--report',
      '/owned/report.json',
    ],
    [
      '--runtime',
      '/owned/runtime',
      '--configuration',
      'a'.repeat(64),
      '--report',
      '/owned/runtime/configuration.json',
    ],
    [
      '--runtime',
      '/owned/runtime',
      '--configuration',
      'a'.repeat(64),
      '--report',
      '/owned/runtime',
    ],
  ])
    assert.throws(() => parsePdfStoreProofArguments(args));
});
test('proof import has no database listener, corpus or candidate execution side effects', async () => {
  const path = fileURLToPath(new URL('./pdf-ingestion-store-proof.mjs', import.meta.url));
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
test('existing report and noncanonical runtime/report parents refuse before setup/candidate/DB', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'owned-pdf-store-guard-'));
  try {
    const report = join(directory, 'existing.json');
    await writeFile(report, 'owned sentinel');
    const args = ['--runtime', directory, '--configuration', 'a'.repeat(64), '--report', report];
    await assert.rejects(runPdfStoreProof(args), /arguments refused/);
    assert.equal(await readFile(report, 'utf8'), 'owned sentinel');
    const link = directory + '-alias';
    await symlink(directory, link);
    try {
      await assert.rejects(
        runPdfStoreProof([
          '--runtime',
          link,
          '--configuration',
          'a'.repeat(64),
          '--report',
          join(directory, 'new.json'),
        ]),
        /arguments refused/,
      );
      await assert.rejects(
        runPdfStoreProof([
          '--runtime',
          directory,
          '--configuration',
          'a'.repeat(64),
          '--report',
          join(link, 'new.json'),
        ]),
        /arguments refused/,
      );
    } finally {
      await rm(link);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('unowned database target refuses before runtime/corpus reads or SQL mutations', async () => {
  const { runPdfIngestionRuntimeProof } =
    await import('../apps/server/dist/test-support/pdf-ingestion-runtime.js');
  const report = await runPdfIngestionRuntimeProof({
    product: { kind: 'compiled-source', directory: resolve(import.meta.dirname, '..') },
    connectionString: 'postgresql://127.0.0.1:1/forbidden_not_postgres',
    runtimeDirectory: '/nonexistent-owned-proof-candidate',
    configurationSha256: 'a'.repeat(64),
    corpusDirectory: '/nonexistent-owned-proof-corpus',
    goldenPath: '/nonexistent-owned-proof-golden',
  });
  assert.equal(report.capabilityAvailable, false);
  assert.deepEqual(report.cases, []);
  assert.deepEqual(report.checks, []);
  assert.deepEqual(report.failures, [
    { stage: 'isolated-admin-guard', code: 'OWNED_PROOF_FAILED' },
  ]);
  assert.equal(report.cleanup.databaseDropped, false);
});

test('mock-admin unit receipt distinguishes pool cleanup from a database actually created', async (t) => {
  const keys = ['LEGAL_TEST_DATABASE_URL', 'LEGAL_TEST_POSTGRES_DATA_DIRECTORY'];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const connectionString = 'postgresql://127.0.0.1:1/postgres';
  const directory = '/tmp/legal-workbench-pg-AbC123/data';
  const query = t.mock.method(pg.Pool.prototype, 'query', () =>
    Promise.resolve({
      rows: [{ database: 'postgres', directory }],
    }),
  );
  try {
    process.env.LEGAL_TEST_DATABASE_URL = connectionString;
    process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY = directory;
    const { runPdfIngestionRuntimeProof } =
      await import('../apps/server/dist/test-support/pdf-ingestion-runtime.js');
    const report = await runPdfIngestionRuntimeProof({
      product: { kind: 'compiled-source', directory: resolve(import.meta.dirname, '..') },
      connectionString,
      runtimeDirectory: '/nonexistent-owned-proof-candidate',
      configurationSha256: 'a'.repeat(64),
      corpusDirectory: '/nonexistent-owned-proof-corpus',
      goldenPath: '/nonexistent-owned-proof-golden',
    });
    assert.equal(report.capabilityAvailable, false);
    assert.deepEqual(report.failures, [
      { stage: 'fresh-own-source-runtime-probe', code: 'ERR_ASSERTION' },
    ]);
    assert.deepEqual(report.cases, []);
    assert.equal(report.cleanup.databaseDropped, false, 'no CREATE DATABASE was reached');
    assert.equal(
      query.mock.callCount(),
      2,
      'only the two mocked isolated-admin verification reads occur',
    );
  } finally {
    t.mock.restoreAll();
    for (const key of keys) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
});
