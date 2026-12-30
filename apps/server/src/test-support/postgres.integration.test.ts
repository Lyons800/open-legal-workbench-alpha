import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from './postgres.js';

test(
  'isolated test database teardown never terminates independent sessions',
  { timeout: 15_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the isolated PostgreSQL test runner');
    const observer = new pg.Pool({ connectionString });
    await assertIsolatedTestAdmin(observer);
    const exists = async (name: string) =>
      (await observer.query('SELECT 1 FROM pg_database WHERE datname=$1', [name])).rowCount === 1;
    const fixture = async () => {
      const admin = new pg.Pool({ connectionString });
      await assertIsolatedTestAdmin(admin);
      const databaseName = `legal_cleanup_${randomUUID().replaceAll('-', '')}`;
      await admin.query(`CREATE DATABASE ${databaseName}`);
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      const client = new pg.Client({ connectionString: address.toString() });
      await client.connect();
      return { admin, databaseName, client };
    };
    try {
      await t.test(
        'rejects an unowned database name and a development admin URL without destructive SQL',
        async () => {
          const admin = new pg.Pool({ connectionString });
          await assert.rejects(
            cleanupTestDatabase({ admin, databaseName: 'postgres', created: true, pools: [] }),
            /unverified test database name/,
          );
          await assert.rejects(admin.query('SELECT 1'), /after calling end/);
          assert.equal(await exists('postgres'), true);
          await assert.rejects(
            cleanupTestDatabase({
              admin: new pg.Pool({ connectionString }),
              databaseName: `legal_${'x'.repeat(32)}_${randomUUID().replaceAll('-', '')}`,
              created: true,
              pools: [],
            }),
            /unverified test database name/,
          );
          const developmentUrl = new URL(connectionString);
          developmentUrl.pathname = '/development';
          const wrongAdmin = new pg.Pool({ connectionString: developmentUrl.toString() });
          try {
            await assert.rejects(
              assertIsolatedTestAdmin(wrongAdmin),
              /unverified PostgreSQL test administration/,
            );
            assert.equal(wrongAdmin.totalCount, 0);
          } finally {
            await wrongAdmin.end();
          }
          const wrongDirectoryAdmin = new pg.Pool({ connectionString });
          const originalDirectory = process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY;
          try {
            process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY = '/tmp/legal-workbench-pg-unowned/data';
            await assert.rejects(
              assertIsolatedTestAdmin(wrongDirectoryAdmin),
              /does not belong to this isolated test cluster/,
            );
          } finally {
            if (originalDirectory === undefined)
              delete process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY;
            else process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY = originalDirectory;
            await wrongDirectoryAdmin.end();
          }
        },
      );

      await t.test(
        'waits for an independently held session to close before normal database deletion',
        async () => {
          const { admin, databaseName, client } = await fixture();
          let closed = false;
          let cleaned = false;
          let release: Promise<void> | undefined;
          try {
            const started = Date.now();
            release = delay(100).then(async () => {
              await client.end();
              closed = true;
            });
            await cleanupTestDatabase({
              admin,
              databaseName,
              created: true,
              pools: [],
              timeoutMs: 2000,
            });
            cleaned = true;
            await release;
            assert.ok(Date.now() - started >= 75, 'Cleanup must wait for the independent session');
            assert.equal(await exists(databaseName), false);
          } finally {
            await release;
            if (!closed) await client.end();
            if (!cleaned)
              await cleanupTestDatabase({
                admin: new pg.Pool({ connectionString }),
                databaseName,
                created: true,
                pools: [],
              });
          }
        },
      );

      await t.test(
        'a bounded busy-session refusal leaves both database and session alive, then permits retry',
        async () => {
          const { admin, databaseName, client } = await fixture();
          try {
            await assert.rejects(
              cleanupTestDatabase({ admin, databaseName, created: true, pools: [], timeoutMs: 40 }),
              /still has active connections/,
            );
            assert.equal(
              (await client.query<{ alive: number }>('SELECT 1 AS alive')).rows[0]?.alive,
              1,
            );
            assert.equal(await exists(databaseName), true);
            await assert.rejects(admin.query('SELECT 1'), /after calling end/);
          } finally {
            await client.end();
            await cleanupTestDatabase({
              admin: new pg.Pool({ connectionString }),
              databaseName,
              created: true,
              pools: [],
            });
          }
          assert.equal(await exists(databaseName), false);
        },
      );
    } finally {
      await observer.end();
    }
  },
);
