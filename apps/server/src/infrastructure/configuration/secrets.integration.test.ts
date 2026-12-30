import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { syntheticProcessingConfiguration } from '../../test-support/processing.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { prepareApplicationRole } from '../postgres/application-role.js';
import { migrate } from '../postgres/migrate.js';
import { preflightResult } from '../postgres/preflight.js';

const execute = promisify(execFile);
const command = (name: string) => fileURLToPath(new URL(`../../${name}.js`, import.meta.url));
const clean = { PATH: process.env.PATH };
const errors = {
  main: 'The API refused or could not load its explicit configuration.\n',
  worker: 'The extraction worker refused or could not load its explicit configuration.\n',
  'model-worker':
    'Assessment worker refused or unavailable. Check its explicit configuration and migration status.\n',
};

test('all runtime executables refuse invalid file secrets without database/provider contact or private diagnostics', async () => {
  let connections = 0;
  const sink = createServer((socket) => {
    connections++;
    socket.destroy();
  });
  await new Promise<void>((resolve) => sink.listen(0, '127.0.0.1', resolve));
  const address = sink.address();
  assert.ok(address && typeof address !== 'string');
  const directory = await mkdtemp(join(tmpdir(), 'legal-secret-startup-'));
  const file = join(directory, 'PRIVATE-FILE-PATH');
  const profileFile = join(directory, 'descriptor.json');
  try {
    await writeFile(file, 'PRIVATE-CONTENT', { mode: 0o644 });
    await writeFile(
      profileFile,
      JSON.stringify({
        ...syntheticProcessingConfiguration,
        profiles: syntheticProcessingConfiguration.profiles.map((profile) => ({
          ...profile,
          reviewBudget: {
            currency: 'GBP',
            reservationMicros: 1,
            maxOutstandingMicros: 10,
            maxConcurrentInvocations: 1,
          },
        })),
      }),
      { mode: 0o600 },
    );
    const base = {
      ...clean,
      LEGAL_DATABASE_URL: `postgresql://legal_workbench_app:PRIVATE-DB@127.0.0.1:${address.port}/synthetic`,
      LEGAL_PUBLIC_ORIGIN: 'https://synthetic.example.invalid',
      LEGAL_OIDC_ISSUER: `https://127.0.0.1:${address.port}`,
      LEGAL_OIDC_CLIENT_ID: 'synthetic',
      LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1',
      LEGAL_OIDC_CLIENT_SECRET: 'PRIVATE-OIDC',
      LEGAL_WORKER_MODE: '1',
      LEGAL_ASSESSMENT_WORKER_MODE: '1',
      LEGAL_PROCESSOR_CONFIG_FILE: profileFile,
    };
    for (const name of ['main', 'worker', 'model-worker', 'commands/preflight'] as const) {
      for (const variant of [
        { LEGAL_DATABASE_URL_FILE: file }, // conflict: must not choose the direct value
        { LEGAL_DATABASE_URL: undefined, LEGAL_DATABASE_URL_FILE: file }, // broad mode
        {
          LEGAL_DATABASE_URL: undefined,
          LEGAL_DATABASE_URL_FILE: join(directory, 'PRIVATE-ABSENT'),
        },
        { LEGAL_UNKNOWN_SECRET_FILE: file },
        { LEGAL_MODEL_UNDECLARED_FILE: file },
      ]) {
        await assert.rejects(
          execute(
            process.execPath,
            [command(name), ...(name === 'commands/preflight' ? [] : ['--once'])],
            {
              env: { ...base, ...variant },
              timeout: 5000,
            },
          ),
          (error: unknown) => {
            const failed = error as Error & { code: number; stdout: string; stderr: string };
            assert.equal(failed.code, 1);
            if (name === 'commands/preflight') {
              assert.deepEqual(JSON.parse(failed.stdout), preflightResult('unavailable'));
              assert.equal(failed.stderr, '');
            } else {
              assert.equal(failed.stdout, '');
              assert.equal(failed.stderr, errors[name]);
            }
            assert.equal(`${failed.stdout}${failed.stderr}`.includes('PRIVATE'), false);
            return true;
          },
        );
      }
    }
    // Missing/invalid declared credentials must also refuse before the otherwise valid DB URL.
    const invalidModel = join(directory, 'invalid-model');
    await writeFile(invalidModel, 'synthetic-é-key', { mode: 0o600 });
    for (const credentials of [{}, { LEGAL_MODEL_SYNTHETIC_KEY_FILE: invalidModel }]) {
      await assert.rejects(
        execute(process.execPath, [command('model-worker'), '--once'], {
          env: { ...base, ...credentials },
          timeout: 5000,
        }),
        (error: unknown) => {
          const failed = error as Error & { code: number; stdout: string; stderr: string };
          assert.equal(failed.code, 1);
          assert.equal(failed.stdout, '');
          assert.equal(failed.stderr, errors['model-worker']);
          return true;
        },
      );
    }
    assert.equal(connections, 0, 'invalid secret configuration must precede external dependencies');
  } finally {
    await new Promise<void>((resolve, reject) =>
      sink.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(directory, { recursive: true, force: true });
  }
});

test('file-backed application secrets work through API, isolated ingestion, assessment and read-only preflight executables', async (t) => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
  const admin = new pg.Pool({ connectionString });
  const databaseName = `legal_file_secrets_${randomUUID().replaceAll('-', '')}`;
  const address = new URL(connectionString);
  address.pathname = `/${databaseName}`;
  const directory = await mkdtemp(join(tmpdir(), 'legal-composition-secrets-'));
  let owner: pg.Pool | undefined;
  let databaseCreated = false;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    owner = new pg.Pool({ connectionString: address.toString() });
    await migrate(owner);
    await prepareApplicationRole(owner);
    address.username = 'legal_workbench_app';
    const database = join(directory, 'database');
    const oidc = join(directory, 'oidc');
    const model = join(directory, 'model');
    const profiles = join(directory, 'descriptor.json');
    await writeFile(database, `${address.toString()}\n`, { mode: 0o600 });
    await writeFile(oidc, 'synthetic-oidc-secret\r\n', { mode: 0o600 });
    await writeFile(model, 'synthetic-model-secret\n', { mode: 0o600 });
    await writeFile(
      profiles,
      JSON.stringify({
        ...syntheticProcessingConfiguration,
        profiles: syntheticProcessingConfiguration.profiles.map((profile) => ({
          ...profile,
          reviewBudget: {
            currency: 'GBP',
            reservationMicros: 1,
            maxOutstandingMicros: 10,
            maxConcurrentInvocations: 1,
          },
        })),
      }),
      { mode: 0o600 },
    );
    const environment = { ...clean, LEGAL_DATABASE_URL_FILE: database };
    const snapshot = async () =>
      (
        await owner!.query<{ migrations: unknown; ingestions: number; assessments: number }>(`SELECT
      (SELECT jsonb_agg(row_to_json(m) ORDER BY version) FROM workbench.schema_migrations m) AS migrations,
      (SELECT count(*)::int FROM workbench.ingestion_jobs) AS ingestions,
      (SELECT count(*)::int FROM workbench.assessment_contexts) AS assessments`)
      ).rows[0];
    const before = await snapshot();
    await t.test(
      'preflight resolves the runtime file and remains read-only with no admin fallback',
      async () => {
        const result = await execute(process.execPath, [command('commands/preflight')], {
          env: { ...environment, LEGAL_ADMIN_DATABASE_URL: 'PRIVATE-ADMIN-UNUSED' },
          timeout: 10000,
        });
        assert.equal(result.stderr, '');
        assert.deepEqual(JSON.parse(result.stdout), preflightResult('compatible'));
        assert.deepEqual(await snapshot(), before);
      },
    );
    await t.test(
      'ingestion probes the real isolated parser then opens its empty disposable queue',
      async () => {
        const result = await execute(process.execPath, [command('worker'), '--once'], {
          env: {
            ...environment,
            LEGAL_WORKER_MODE: '1',
            LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1',
          },
          timeout: 15000,
        });
        assert.equal(result.stdout, 'Document extraction worker started.\n');
        assert.equal(result.stderr, '');
        assert.deepEqual(await snapshot(), before);
      },
    );
    await t.test(
      'assessment resolves only the declared model file and does not dispatch an empty queue',
      async () => {
        const result = await execute(process.execPath, [command('model-worker'), '--once'], {
          env: {
            ...environment,
            LEGAL_ASSESSMENT_WORKER_MODE: '1',
            LEGAL_PROCESSOR_CONFIG_FILE: profiles,
            LEGAL_MODEL_SYNTHETIC_KEY_FILE: model,
          },
          timeout: 10000,
        });
        assert.equal(result.stdout, 'Assessment worker started.\n');
        assert.equal(result.stderr, '');
        assert.deepEqual(await snapshot(), before);
      },
    );
    await t.test(
      'API resolves separate OIDC and DB files before serving and drains on SIGTERM',
      async () => {
        const reservation = createServer();
        await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve));
        const endpoint = reservation.address();
        assert.ok(endpoint && typeof endpoint !== 'string');
        await new Promise<void>((resolve, reject) =>
          reservation.close((error) => (error ? reject(error) : resolve())),
        );
        const child = spawn(process.execPath, [command('main')], {
          env: {
            ...environment,
            LEGAL_PUBLIC_ORIGIN: 'https://synthetic.example.invalid',
            LEGAL_OIDC_ISSUER: 'https://identity.example.invalid',
            LEGAL_OIDC_CLIENT_ID: 'synthetic',
            LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1',
            LEGAL_OIDC_CLIENT_SECRET_FILE: oidc,
            LEGAL_PORT: String(endpoint.port),
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (bytes: Buffer) => {
          stdout += bytes.toString();
        });
        child.stderr.on('data', (bytes: Buffer) => {
          stderr += bytes.toString();
        });
        const closed = once(child, 'close');
        const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
        try {
          await new Promise<void>((resolve, reject) => {
            child.stdout.on('data', () => {
              if (stdout.includes('Legal workbench API started (oidc).')) resolve();
            });
            child.once('error', reject);
            child.once('exit', () => reject(new Error('Synthetic API exited before startup.')));
          });
          const status = await new Promise<number | undefined>((resolve, reject) => {
            const request = get(
              `http://127.0.0.1:${endpoint.port}/api/session`,
              {
                headers: { Host: 'synthetic.example.invalid' },
                signal: AbortSignal.timeout(3000),
              },
              (response) => {
                response.resume();
                response.once('end', () => resolve(response.statusCode));
              },
            );
            request.once('error', reject);
          });
          assert.equal(status, 401);
          child.kill('SIGTERM');
          await closed;
          assert.equal(child.exitCode, 0);
          assert.equal(stderr, '');
          assert.equal(stdout, 'Legal workbench API started (oidc).\n');
          assert.deepEqual(await snapshot(), before);
        } finally {
          clearTimeout(timer);
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
          await closed;
        }
      },
    );
  } finally {
    await cleanupTestDatabase({ admin, databaseName, created: databaseCreated, pools: [owner] });
    await rm(directory, { recursive: true, force: true });
  }
});
