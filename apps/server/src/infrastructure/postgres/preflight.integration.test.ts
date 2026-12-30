import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import pg from 'pg';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { migrate, MIGRATION_MANIFEST } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { inspectDatabasePreflight, preflightResult } from './preflight.js';

const execute = promisify(execFile);
const command = fileURLToPath(new URL('../../commands/preflight.js', import.meta.url));

test('read-only installation preflight checks real schema and runtime authority without repair', async (t) => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
  const admin = new pg.Pool({ connectionString });
  const databaseName = `legal_preflight_${randomUUID().replaceAll('-', '')}`;
  const extraRole = `legal_extra_${randomUUID().replaceAll('-', '')}`;
  const address = new URL(connectionString);
  address.pathname = `/${databaseName}`;
  let owner: pg.Pool | undefined;
  let application: pg.Pool | undefined;
  let databaseCreated = false;
  let roleCreated = false;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    owner = new pg.Pool({ connectionString: address.toString() });
    if (!(await admin.query("SELECT 1 FROM pg_roles WHERE rolname='legal_workbench_app'")).rowCount)
      await admin.query(
        'CREATE ROLE legal_workbench_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',
      );
    const appAddress = new URL(address);
    appAddress.username = 'legal_workbench_app';
    application = new pg.Pool({
      connectionString: appAddress.toString(),
      max: 1,
      connectionTimeoutMillis: 1000,
      statement_timeout: 500,
      query_timeout: 1000,
    });
    const inspect = () => inspectDatabasePreflight(application!);
    const assertStatus = async (status: Parameters<typeof preflightResult>[0]) =>
      assert.deepEqual(await inspect(), preflightResult(status));

    await t.test('absent schema is refused and never created', async () => {
      await assertStatus('schema-incompatible');
      assert.equal(
        (
          await owner!.query<{ absent: boolean }>(
            "SELECT to_regnamespace('workbench') IS NULL AS absent",
          )
        ).rows[0]?.absent,
        true,
      );
    });
    await migrate(owner);
    await prepareApplicationRole(owner);
    const firmId = randomUUID();
    await owner.query('INSERT INTO workbench.firms(id) VALUES($1)', [firmId]);
    const before = async () =>
      (
        await owner!.query<{ migrations: unknown; firms: unknown; grants: string | null }>(`SELECT
      (SELECT jsonb_agg(row_to_json(m) ORDER BY version) FROM workbench.schema_migrations m) AS migrations,
      (SELECT jsonb_agg(row_to_json(f) ORDER BY id) FROM workbench.firms f) AS firms,
      (SELECT relacl::text FROM pg_class WHERE oid='workbench.schema_migrations'::regclass) AS grants`)
      ).rows[0];
    await t.test(
      'exact installation succeeds through runtime credentials and makes no changes',
      async () => {
        const snapshot = await before();
        await assertStatus('compatible');
        assert.deepEqual(await before(), snapshot);
        await assert.rejects(
          application!.query(
            'INSERT INTO workbench.schema_migrations(version,name,sha256) VALUES(999,$1,$2)',
            ['forbidden', 'a'.repeat(64)],
          ),
        );
        assert.equal(
          (
            await application!.query<{ transaction_read_only: string }>(
              'SHOW transaction_read_only',
            )
          ).rows[0]?.transaction_read_only,
          'off',
        );
      },
    );
    await t.test(
      'ledger mutations and namespace creation are refused without resetting grants',
      async () => {
        const serverVersion = (
          await owner!.query<{ version: string }>(
            "SELECT current_setting('server_version_num') AS version",
          )
        ).rows[0]!.version;
        const privileges = [
          'INSERT',
          'UPDATE',
          'DELETE',
          'TRUNCATE',
          'REFERENCES',
          'TRIGGER',
          'INSERT(version)',
          'UPDATE(name)',
          'REFERENCES(version)',
          ...(Number(serverVersion) >= 170000 ? ['MAINTAIN'] : []),
        ];
        const changes = privileges.map((privilege) => [
          `GRANT ${privilege} ON workbench.schema_migrations TO legal_workbench_app`,
          `REVOKE ${privilege} ON workbench.schema_migrations FROM legal_workbench_app`,
        ]);
        changes.push(
          [
            'GRANT CREATE ON SCHEMA workbench TO legal_workbench_app',
            'REVOKE CREATE ON SCHEMA workbench FROM legal_workbench_app',
          ],
          [
            `GRANT CREATE ON DATABASE ${databaseName} TO legal_workbench_app`,
            `REVOKE CREATE ON DATABASE ${databaseName} FROM legal_workbench_app`,
          ],
        );
        const acl = async () =>
          (
            await owner!.query<{ state: unknown }>(`SELECT jsonb_build_object(
        'table', (SELECT relacl::text FROM pg_class WHERE oid='workbench.schema_migrations'::regclass),
        'columns', (SELECT jsonb_agg(attacl::text ORDER BY attnum) FROM pg_attribute WHERE attrelid='workbench.schema_migrations'::regclass AND attnum>0),
        'schema', (SELECT nspacl::text FROM pg_namespace WHERE nspname='workbench'),
        'database', (SELECT datacl::text FROM pg_database WHERE datname=current_database())) AS state`)
          ).rows[0]!.state;
        for (const [grant, revoke] of changes) {
          await owner!.query(grant!);
          try {
            const prior = await acl();
            await assertStatus('role-refused');
            assert.deepEqual(await acl(), prior);
          } finally {
            await owner!.query(revoke!);
          }
          await assertStatus('compatible');
        }
      },
    );
    await t.test(
      'behind, gap, ahead, renamed and changed histories are refused without repair',
      async () => {
        for (const row of [MIGRATION_MANIFEST[0]!, MIGRATION_MANIFEST.at(-1)!]) {
          await owner!.query('DELETE FROM workbench.schema_migrations WHERE version=$1', [
            row.version,
          ]);
          try {
            await assertStatus('schema-incompatible');
          } finally {
            await owner!.query(
              'INSERT INTO workbench.schema_migrations(version,name,sha256) VALUES($1,$2,$3)',
              [row.version, row.name, row.sha256],
            );
          }
        }
        await owner!.query(
          "INSERT INTO workbench.schema_migrations(version,name,sha256) VALUES(999,'PRIVATE-FUTURE','PRIVATE-HASH')",
        );
        try {
          await assertStatus('schema-incompatible');
        } finally {
          await owner!.query('DELETE FROM workbench.schema_migrations WHERE version=999');
        }
        for (const column of ['name', 'sha256']) {
          const original = MIGRATION_MANIFEST[0]!;
          await owner!.query(
            `UPDATE workbench.schema_migrations SET ${column}='PRIVATE-CHANGED' WHERE version=$1`,
            [original.version],
          );
          try {
            await assertStatus('schema-incompatible');
          } finally {
            await owner!.query(
              `UPDATE workbench.schema_migrations SET ${column}=$1 WHERE version=$2`,
              [original[column as 'name' | 'sha256'], original.version],
            );
          }
        }
      },
    );
    await t.test(
      'old ledger grants remain refused until the explicit operator refresh',
      async () => {
        await owner!.query('REVOKE SELECT ON workbench.schema_migrations FROM legal_workbench_app');
        try {
          await assertStatus('unavailable');
          assert.equal(
            (
              await owner!.query<{ allowed: boolean }>(
                "SELECT has_table_privilege('legal_workbench_app','workbench.schema_migrations','SELECT') AS allowed",
              )
            ).rows[0]?.allowed,
            false,
          );
        } finally {
          await prepareApplicationRole(owner!);
        }
        await assertStatus('compatible');
      },
    );
    await t.test(
      'missing required grants and excess mutation privilege both fail closed',
      async () => {
        for (const [change, undo] of [
          [
            'REVOKE SELECT ON workbench.evidence_spans FROM legal_workbench_app',
            'GRANT SELECT ON workbench.evidence_spans TO legal_workbench_app',
          ],
          [
            'REVOKE UPDATE(idle_expires_at) ON workbench.authentication_sessions FROM legal_workbench_app',
            'GRANT UPDATE(idle_expires_at) ON workbench.authentication_sessions TO legal_workbench_app',
          ],
          [
            'REVOKE EXECUTE ON FUNCTION workbench.lock_authorized_document(uuid,uuid,uuid) FROM legal_workbench_app',
            'GRANT EXECUTE ON FUNCTION workbench.lock_authorized_document(uuid,uuid,uuid) TO legal_workbench_app',
          ],
          [
            'GRANT UPDATE ON workbench.principals TO legal_workbench_app',
            'REVOKE UPDATE ON workbench.principals FROM legal_workbench_app',
          ],
          [
            'GRANT SELECT ON workbench.identity_admin_audit TO legal_workbench_app',
            'REVOKE SELECT ON workbench.identity_admin_audit FROM legal_workbench_app',
          ],
        ]) {
          await owner!.query(change!);
          try {
            await assertStatus('role-refused');
          } finally {
            await owner!.query(undo!);
          }
        }
      },
    );
    await t.test(
      'membership, database/schema ownership and dangerous role attributes are refused',
      async () => {
        await admin.query(`CREATE ROLE ${extraRole}`);
        roleCreated = true;
        const restoreOwner = (await owner!.query<{ owner: string }>('SELECT current_user AS owner'))
          .rows[0]!.owner;
        assert.match(restoreOwner, /^[a-z_][a-z0-9_]*$/);
        for (const [change, undo] of [
          [
            `GRANT ${extraRole} TO legal_workbench_app`,
            `REVOKE ${extraRole} FROM legal_workbench_app`,
          ],
          [
            `ALTER DATABASE ${databaseName} OWNER TO legal_workbench_app`,
            `ALTER DATABASE ${databaseName} OWNER TO ${restoreOwner}`,
          ],
          [
            'ALTER SCHEMA workbench OWNER TO legal_workbench_app',
            `ALTER SCHEMA workbench OWNER TO ${restoreOwner}`,
          ],
          ['ALTER ROLE legal_workbench_app NOLOGIN', 'ALTER ROLE legal_workbench_app LOGIN'],
          [
            'ALTER ROLE legal_workbench_app CREATEROLE',
            'ALTER ROLE legal_workbench_app NOCREATEROLE',
          ],
          [
            'ALTER ROLE legal_workbench_app BYPASSRLS',
            'ALTER ROLE legal_workbench_app NOBYPASSRLS',
          ],
          [
            'ALTER ROLE legal_workbench_app SUPERUSER',
            'ALTER ROLE legal_workbench_app NOSUPERUSER',
          ],
          ['ALTER ROLE legal_workbench_app CREATEDB', 'ALTER ROLE legal_workbench_app NOCREATEDB'],
          [
            'ALTER ROLE legal_workbench_app REPLICATION',
            'ALTER ROLE legal_workbench_app NOREPLICATION',
          ],
        ]) {
          await owner!.query(change!);
          try {
            await assertStatus('role-refused');
          } finally {
            await owner!.query(undo!);
            // ALTER OWNER can rewrite ACLs; fixture cleanup explicitly restores supported grants.
            await prepareApplicationRole(owner!);
          }
          await assertStatus('compatible');
        }
        assert.deepEqual(await inspectDatabasePreflight(owner!), preflightResult('role-refused'));
      },
    );
    await t.test(
      'inspection statements run within read-only repeatable-read transaction',
      async () => {
        const observed: string[] = [];
        const connect = application!.connect.bind(application);
        const instrumented = {
          connect: async () => {
            const owned = await connect();
            const query = owned.query.bind(owned);
            owned.query = (async (...args: unknown[]) => {
              const sql = args[0];
              if (typeof sql === 'string') observed.push(sql);
              if (sql === "SET LOCAL idle_in_transaction_session_timeout = '3000ms'") {
                const state = await query(
                  "SELECT current_setting('transaction_read_only') AS ro, current_setting('transaction_isolation') AS isolation, current_setting('search_path') AS search_path",
                );
                assert.deepEqual(state.rows[0], {
                  ro: 'on',
                  isolation: 'repeatable read',
                  search_path: 'pg_catalog',
                });
                await assert.rejects(
                  query('DELETE FROM workbench.authentication_sessions WHERE false'),
                  /read-only transaction/,
                );
                await query('ROLLBACK');
                await query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
                await query('SET LOCAL search_path = pg_catalog');
              }
              return query(...(args as [string]));
            }) as typeof owned.query;
            const release = owned.release.bind(owned);
            owned.release = (error?: Error | boolean) => {
              owned.query = query;
              owned.release = release;
              release(error);
            };
            return owned;
          },
        } as unknown as pg.Pool;
        assert.deepEqual(
          await inspectDatabasePreflight(instrumented),
          preflightResult('compatible'),
        );
        assert.equal(observed[0], 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
        assert.equal(observed.at(-1), 'ROLLBACK');
      },
    );
    await t.test(
      'actual CLI succeeds and schema failures never disclose private ledger values',
      async () => {
        const env = {
          PATH: process.env.PATH,
          LEGAL_DATABASE_URL: appAddress.toString(),
          LEGAL_ADMIN_DATABASE_URL: 'PRIVATE-ADMIN-UNUSED',
        };
        const result = await execute(process.execPath, [command], { env, timeout: 10000 });
        assert.equal(result.stderr, '');
        assert.deepEqual(JSON.parse(result.stdout), preflightResult('compatible'));
        await owner!.query(
          "UPDATE workbench.schema_migrations SET name='PRIVATE-MATTER-MARKER' WHERE version=1",
        );
        try {
          await assert.rejects(
            execute(process.execPath, [command], { env, timeout: 10000 }),
            (error: unknown) => {
              const failed = error as Error & { code: number; stdout: string; stderr: string };
              assert.equal(failed.code, 1);
              assert.equal(failed.stderr, '');
              assert.deepEqual(JSON.parse(failed.stdout), preflightResult('schema-incompatible'));
              assert.equal(failed.stdout.includes('PRIVATE'), false);
              return true;
            },
          );
        } finally {
          await owner!.query('UPDATE workbench.schema_migrations SET name=$1 WHERE version=1', [
            MIGRATION_MANIFEST[0]!.name,
          ]);
        }
      },
    );
    await assertStatus('compatible');
  } finally {
    await cleanupTestDatabase({
      admin,
      databaseName,
      created: databaseCreated,
      pools: [application, owner],
      afterDrop: async () => {
        if (roleCreated) await admin.query(`DROP ROLE ${extraRole}`);
      },
    });
  }
});
