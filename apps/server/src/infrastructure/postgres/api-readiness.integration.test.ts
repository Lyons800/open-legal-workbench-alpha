import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { get } from 'node:http';
import { createServer, type Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import pg from 'pg';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { migrate, MIGRATION_MANIFEST } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { ApiReadiness } from './api-readiness.js';
import { inspectDatabasePreflight, preflightResult } from './preflight.js';

async function untilReady(check: () => Promise<boolean>, expected: boolean) {
  const expires = performance.now() + 4000;
  while (performance.now() < expires) {
    if ((await check()) === expected) return;
    await delay(100);
  }
  assert.fail(
    'Owned readiness did not reach the expected state within its bounded recovery window',
  );
}

async function api(connectionString: string) {
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) =>
    reservation.close((e) => (e ? reject(e) : resolve())),
  );
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('../../main.js', import.meta.url))],
    {
      env: {
        PATH: process.env.PATH,
        LEGAL_DATABASE_URL: connectionString,
        LEGAL_PUBLIC_ORIGIN: 'https://firm.example.invalid',
        LEGAL_OIDC_ISSUER: 'https://identity.example.invalid',
        LEGAL_OIDC_CLIENT_ID: 'synthetic',
        LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1',
        LEGAL_OIDC_CLIENT_SECRET: 'PRIVATE-SYNTHETIC-SECRET',
        LEGAL_PORT: String(address.port),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (bytes: Buffer) => {
    stdout += bytes.toString();
  });
  child.stderr.on('data', (bytes: Buffer) => {
    stderr += bytes.toString();
  });
  const closed = once(child, 'close');
  const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
  const stop = async () => {
    child.kill('SIGTERM');
    await closed;
    clearTimeout(timer);
    assert.equal(child.exitCode, 0);
    assert.equal(stderr, '');
    assert.equal(stdout, 'Legal workbench API started (oidc).\n');
  };
  try {
    await new Promise<void>((resolve, reject) => {
      child.stdout.on('data', () => {
        if (stdout.includes('API started (oidc).')) resolve();
      });
      child.once('error', reject);
      child.once('exit', () => reject(new Error('Owned API exited before startup')));
    });
  } catch (error) {
    await stop();
    throw error;
  }
  return {
    stop,
    request: (path: string, host?: string) =>
      new Promise<{ status: number; body: string; cache: string | undefined }>(
        (resolve, reject) => {
          const request = get(
            `http://127.0.0.1:${address.port}${path}`,
            {
              ...(host ? { headers: { Host: host } } : {}),
              signal: AbortSignal.timeout(4000),
            },
            (response) => {
              let body = '';
              response.setEncoding('utf8');
              response.on('data', (chunk) => {
                body += chunk;
              });
              response.on('end', () =>
                resolve({
                  status: response.statusCode!,
                  body,
                  cache: response.headers['cache-control'],
                }),
              );
              response.on('error', reject);
            },
          );
          request.once('error', reject);
        },
      ),
  };
}

test('API readiness is a bounded read-only schema/role snapshot with recovery and separate liveness', async (t) => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
  const admin = new pg.Pool({ connectionString });
  const databaseName = `legal_readiness_${randomUUID().replaceAll('-', '')}`;
  const address = new URL(connectionString);
  address.pathname = `/${databaseName}`;
  let owner: pg.Pool | undefined;
  let created = false;
  let readiness: ApiReadiness | undefined;
  let running: Awaited<ReturnType<typeof api>> | undefined;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query(`CREATE DATABASE ${databaseName}`);
    created = true;
    owner = new pg.Pool({ connectionString: address.toString() });
    if (!(await admin.query("SELECT 1 FROM pg_roles WHERE rolname='legal_workbench_app'")).rowCount)
      await admin.query(
        'CREATE ROLE legal_workbench_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',
      );
    address.username = 'legal_workbench_app';
    readiness = new ApiReadiness(address.toString());
    running = await api(address.toString());
    const readyHttp = async () => (await running!.request('/readyz')).status === 200;
    await t.test(
      'an absent schema remains absent while liveness is independent and origin checks remain on application routes',
      async () => {
        assert.equal(await readiness!.check(), false);
        assert.deepEqual(await running!.request('/healthz'), {
          status: 200,
          body: '{"status":"alive"}',
          cache: 'no-store',
        });
        assert.deepEqual(await running!.request('/readyz'), {
          status: 503,
          body: '{"status":"not-ready"}',
          cache: 'no-store',
        });
        assert.equal((await running!.request('/api/session')).status, 403);
        // Canonical HTTPS Host alone does not turn an unauthenticated session into readiness.
        assert.equal((await running!.request('/api/session', 'firm.example.invalid')).status, 401);
        assert.equal(
          (
            await owner!.query<{ schema: string | null }>(
              "SELECT to_regnamespace('workbench') AS schema",
            )
          ).rows[0]?.schema,
          null,
        );
      },
    );
    await migrate(owner);
    await prepareApplicationRole(owner);
    await t.test(
      'compatible schema recovers without restart; concurrent checks share one probe and bounded completion cache',
      async () => {
        await untilReady(() => readiness!.check(), true);
        await untilReady(readyHttp, true);
        await delay(1050);
        const first = readiness!.check();
        const others = Array.from({ length: 30 }, () => readiness!.check());
        for (const pending of others) assert.equal(pending, first);
        assert.deepEqual(await Promise.all([first, ...others]), Array(31).fill(true));
        const clients = await owner!.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND application_name='open-legal-workbench-api-readiness'",
        );
        assert.ok(
          clients.rows[0]!.count <= 2,
          'each API readiness composition owns at most one connection',
        );
        const snapshot = await owner!.query(
          'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
        );
        const locker = await owner!.connect();
        await locker.query('BEGIN');
        await locker.query('LOCK TABLE workbench.schema_migrations IN ACCESS EXCLUSIVE MODE');
        try {
          assert.equal(
            await readiness!.check(),
            true,
            'one-second completed snapshot is deliberately cached',
          );
          await delay(1050);
          const start = performance.now();
          assert.equal(await readiness!.check(), false);
          assert.ok(
            performance.now() - start < 2000,
            'locked dependencies refuse within the probe budget',
          );
          assert.equal((await running!.request('/healthz')).status, 200);
        } finally {
          await locker.query('ROLLBACK');
          locker.release();
        }
        await untilReady(() => readiness!.check(), true);
        assert.deepEqual(
          (
            await owner!.query(
              'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
            )
          ).rows,
          snapshot.rows,
        );
      },
    );
    await t.test(
      'behind/ahead/changed histories and unsafe runtime grants refuse without repair, then recover',
      async () => {
        const last = MIGRATION_MANIFEST.at(-1)!;
        for (const [change, restore] of [
          [
            `DELETE FROM workbench.schema_migrations WHERE version=${last.version}`,
            `INSERT INTO workbench.schema_migrations(version,name,sha256) VALUES(${last.version},'${last.name}','${last.sha256}')`,
          ],
          [
            "INSERT INTO workbench.schema_migrations(version,name,sha256) VALUES(999,'PRIVATE-FUTURE','" +
              'a'.repeat(64) +
              "')",
            'DELETE FROM workbench.schema_migrations WHERE version=999',
          ],
          [
            `UPDATE workbench.schema_migrations SET sha256='${'b'.repeat(64)}' WHERE version=${last.version}`,
            `UPDATE workbench.schema_migrations SET sha256='${last.sha256}' WHERE version=${last.version}`,
          ],
          [
            'GRANT SELECT ON workbench.processing_admin_audit TO legal_workbench_app',
            'REVOKE SELECT ON workbench.processing_admin_audit FROM legal_workbench_app',
          ],
        ]) {
          await owner!.query(change!);
          try {
            await untilReady(() => readiness!.check(), false);
            await untilReady(readyHttp, false);
            assert.deepEqual(await running!.request('/readyz'), {
              status: 503,
              body: '{"status":"not-ready"}',
              cache: 'no-store',
            });
            assert.equal((await running!.request('/healthz')).status, 200);
          } finally {
            await owner!.query(restore!);
          }
          await untilReady(() => readiness!.check(), true);
          await untilReady(readyHttp, true);
        }
      },
    );
    await t.test(
      'stopping invalidates a healthy cached result and drains only owned readiness connections',
      async () => {
        await readiness!.stop();
        assert.equal(await readiness!.check(), false);
        await readiness!.stop();
        await running!.stop();
        running = undefined;
        const count = await owner!.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND application_name='open-legal-workbench-api-readiness'",
        );
        assert.equal(count.rows[0]?.count, 0);
      },
    );
  } finally {
    await running?.stop();
    await readiness?.stop();
    await cleanupTestDatabase({ admin, databaseName, created, pools: [owner] });
  }
});

test('aborted preflight destroys its owned active client, awaits rejection and never reuses it', async () => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
  const pool = new pg.Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 1000,
    query_timeout: 0,
  });
  let sleeper: Promise<unknown> | undefined;
  pool.once('acquire', (client: pg.PoolClient) => {
    sleeper = client.query('SELECT pg_sleep(20)').catch(() => undefined);
  });
  pool.on('error', () => {});
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 100);
  try {
    const start = performance.now();
    assert.deepEqual(
      await inspectDatabasePreflight(pool, { signal: controller.signal }),
      preflightResult('unavailable'),
    );
    await sleeper;
    assert.ok(performance.now() - start < 1500);
    assert.equal(pool.totalCount, 0);
    assert.equal(pool.waitingCount, 0);
    // A fresh client remains usable; the destroyed query/transaction was not returned to the pool.
    assert.equal((await pool.query<{ value: number }>('SELECT 1 AS value')).rows[0]?.value, 1);
  } finally {
    clearTimeout(timer);
    await pool.end();
  }
});

test('unresponsive database handshake stays bounded and shutdown refuses future probes without abandoning connections', async () => {
  const sockets = new Set<Socket>();
  const sink = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    socket.resume(); // A synthetic endpoint deliberately never answers the PostgreSQL handshake.
  });
  sink.listen(0, '127.0.0.1');
  await once(sink, 'listening');
  const address = sink.address();
  assert.ok(address && typeof address !== 'string');
  const readiness = new ApiReadiness(
    `postgresql://legal_workbench_app:PRIVATE@127.0.0.1:${address.port}/synthetic`,
  );
  try {
    const pending = readiness.check();
    await delay(25);
    const start = performance.now();
    const stopping = readiness.stop();
    assert.equal(await readiness.check(), false);
    assert.equal(await pending, false);
    await stopping;
    assert.ok(performance.now() - start < 2500);
    // Stop awaits its bounded connect failure, not a detached Promise.race loser.
    const expires = performance.now() + 1000;
    while (sockets.size && performance.now() < expires) await delay(10);
    assert.equal(sockets.size, 0);
  } finally {
    await readiness.stop();
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve, reject) =>
      sink.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
