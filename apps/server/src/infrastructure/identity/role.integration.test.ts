import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { migrate } from '../postgres/migrate.js';
import { prepareApplicationRole } from '../postgres/application-role.js';

test('application role setup refuses ownership, memberships and mutation privilege drift', async (t) => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Use the isolated PostgreSQL runner');
  const admin = new pg.Pool({ connectionString });
  const databaseName = `role_test_${randomUUID().replaceAll('-', '')}`;
  const extraRole = `role_fixture_${randomUUID().replaceAll('-', '')}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.pathname = `/${databaseName}`;
  let pool: pg.Pool | undefined;
  let databaseCreated = false;
  let roleCreated = false;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    pool = new pg.Pool({ connectionString: databaseUrl.toString() });
    await migrate(pool);
    await prepareApplicationRole(pool);
    await prepareApplicationRole(pool);
    await t.test('legitimate existing per-column grants remain usable', async () => {
      const result = await pool!.query<{ allowed: boolean; forbidden: boolean }>(`SELECT
        has_column_privilege('legal_workbench_app', 'workbench.authentication_sessions', 'idle_expires_at', 'UPDATE') AS allowed,
        has_column_privilege('legal_workbench_app', 'workbench.authentication_sessions', 'absolute_expires_at', 'UPDATE') AS forbidden`);
      assert.deepEqual(result.rows[0], { allowed: true, forbidden: false });
    });
    await t.test(
      'SET ROLE memberships are rejected even without inherited privileges',
      async () => {
        await admin.query(`CREATE ROLE ${extraRole}`);
        roleCreated = true;
        await admin.query(`GRANT ${extraRole} TO legal_workbench_app`);
        try {
          await assert.rejects(prepareApplicationRole(pool!), /ownership or role membership/);
        } finally {
          await admin.query(`REVOKE ${extraRole} FROM legal_workbench_app`);
        }
      },
    );
    await t.test(
      'NOLOGIN and REPLICATION roles are refused rather than silently changed',
      async () => {
        for (const [unsafe, restore] of [
          ['NOLOGIN', 'LOGIN'],
          ['REPLICATION', 'NOREPLICATION'],
        ]) {
          await admin.query(`ALTER ROLE legal_workbench_app ${unsafe}`);
          try {
            await assert.rejects(prepareApplicationRole(pool!), /unexpected privileges/);
          } finally {
            await admin.query(`ALTER ROLE legal_workbench_app ${restore}`);
          }
        }
      },
    );
    await t.test(
      'ownership checks are limited to this database and workbench objects',
      async () => {
        for (const [grant, undo] of [
          [
            `ALTER DATABASE ${databaseName} OWNER TO legal_workbench_app`,
            `ALTER DATABASE ${databaseName} OWNER TO CURRENT_USER`,
          ],
          [
            'ALTER SCHEMA workbench OWNER TO legal_workbench_app',
            'ALTER SCHEMA workbench OWNER TO CURRENT_USER',
          ],
          [
            'ALTER TABLE workbench.principals OWNER TO legal_workbench_app',
            'ALTER TABLE workbench.principals OWNER TO CURRENT_USER',
          ],
          [
            'GRANT CREATE ON SCHEMA workbench TO legal_workbench_app',
            'REVOKE CREATE ON SCHEMA workbench FROM legal_workbench_app',
          ],
        ]) {
          await pool!.query(grant!);
          try {
            await assert.rejects(prepareApplicationRole(pool!), /ownership or role membership/);
          } finally {
            await pool!.query(undo!);
          }
        }
        await pool!.query('CREATE SCHEMA unrelated_fixture AUTHORIZATION legal_workbench_app');
        await prepareApplicationRole(pool!);
      },
    );
    await t.test(
      'table-wide and column admin/version/job grants are refused without destructive reset',
      async () => {
        for (const privilege of [
          'UPDATE ON workbench.principals',
          'UPDATE(active) ON workbench.external_identities',
          'INSERT(id) ON workbench.principals',
          'DELETE ON workbench.document_versions',
          'UPDATE(filename) ON workbench.document_versions',
          'UPDATE ON workbench.ingestion_jobs',
          'UPDATE(absolute_expires_at) ON workbench.authentication_sessions',
          'UPDATE(code_verifier) ON workbench.oidc_transactions',
          'TRUNCATE ON workbench.evidence_spans',
        ]) {
          await pool!.query(`GRANT ${privilege} TO legal_workbench_app`);
          try {
            await assert.rejects(prepareApplicationRole(pool!), /mutation privileges/);
          } finally {
            await pool!.query(`REVOKE ${privilege} FROM legal_workbench_app`);
          }
        }
        // A rejected setup did not remove any legitimate original application grants.
        await prepareApplicationRole(pool!);
      },
    );
  } finally {
    await cleanupTestDatabase({
      admin,
      databaseName,
      created: databaseCreated,
      pools: [pool],
      afterDrop: async () => {
        if (roleCreated) await admin.query(`DROP ROLE ${extraRole}`);
      },
    });
  }
});
