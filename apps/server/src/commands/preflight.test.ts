import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { preflightDatabaseUrl } from './preflight.js';
import { preflightResult } from '../infrastructure/postgres/preflight.js';

const execute = promisify(execFile);
const command = fileURLToPath(new URL('./preflight.js', import.meta.url));

test('preflight requires explicit runtime credentials and refuses owner or role overrides', () => {
  const valid = 'postgresql://legal_workbench_app:private-marker@127.0.0.1:5432/workbench';
  assert.equal(preflightDatabaseUrl({ LEGAL_DATABASE_URL: valid }), valid);
  for (const value of [
    undefined,
    '',
    'private-invalid-url',
    'https://private.invalid',
    valid.replace('legal_workbench_app', 'postgres'),
    `${valid}?user=postgres`,
    `${valid}?options=-c%20role%3Dpostgres`,
  ]) {
    assert.throws(
      () =>
        preflightDatabaseUrl({
          LEGAL_DATABASE_URL: value,
          LEGAL_ADMIN_DATABASE_URL: valid.replace('legal_workbench_app', 'postgres'),
        }),
      { message: 'Explicit application database configuration required.' },
    );
  }
});

test('preflight help performs no database access or discovery and prints no inherited values', async () => {
  const result = await execute(process.execPath, [command, '--help'], {
    env: {
      PATH: process.env.PATH,
      LEGAL_DATABASE_URL: 'PRIVATE-INVALID-CONNECTION',
      LEGAL_DATABASE_URL_FILE: '/PRIVATE-UNREAD-FILE',
      LEGAL_ADMIN_DATABASE_URL: 'PRIVATE-ADMIN',
      LEGAL_MODEL_SECRET: 'PRIVATE-MODEL',
    },
    timeout: 5000,
  });
  assert.equal(result.stderr, '');
  assert.match(result.stdout, /^Usage: pnpm self-host:preflight\n/);
  assert.equal(result.stdout.includes('PRIVATE'), false);
});

test('invalid preflight inputs have a fixed nonzero payload-free result without admin fallback', async () => {
  for (const args of [[], ['--unexpected-private-value'], ['--help', 'extra']]) {
    await assert.rejects(
      execute(process.execPath, [command, ...args], {
        env: {
          PATH: process.env.PATH,
          LEGAL_DATABASE_URL: 'PRIVATE-CONNECTION',
          LEGAL_ADMIN_DATABASE_URL: 'PRIVATE-ADMIN',
          LEGAL_OIDC_ISSUER: 'PRIVATE-ISSUER',
        },
        timeout: 5000,
      }),
      (error: unknown) => {
        const result = error as Error & { code: number; stdout: string; stderr: string };
        assert.equal(result.code, 1);
        assert.equal(result.stderr, '');
        assert.deepEqual(JSON.parse(result.stdout), preflightResult('unavailable'));
        assert.equal(result.stdout.includes('PRIVATE'), false);
        return true;
      },
    );
  }
});
