import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { Pool } from 'pg';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { parseProcessingConfiguration } from '../processing-configuration.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';

const execute = promisify(execFile);
const commandPath = fileURLToPath(new URL('./processing.js', import.meta.url));

test(
  'actual operator CLI binds grants to the current catalog, audits CAS and revokes without configuration',
  { timeout: 30_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the isolated PostgreSQL runner.');
    const admin = new Pool({ connectionString, connectionTimeoutMillis: 3000 });
    try {
      await assertIsolatedTestAdmin(admin);
    } catch (error) {
      await admin.end();
      throw error;
    }
    const databaseName = `legal_processing_cli_${randomUUID().replaceAll('-', '')}`;
    const directory = await mkdtemp(join(tmpdir(), 'legal-processing-cli-'));
    let created = false;
    const address = new URL(connectionString);
    address.pathname = `/${databaseName}`;
    const owner = new Pool({ connectionString: address.toString(), connectionTimeoutMillis: 3000 });
    t.after(async () => {
      try {
        await cleanupTestDatabase({ admin, databaseName, created, pools: [owner] });
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    });
    await admin.query(`CREATE DATABASE ${databaseName}`);
    created = true;
    await migrate(owner);
    const firmId = randomUUID();
    await owner.query('INSERT INTO workbench.firms(id) VALUES($1)', [firmId]);
    const config = join(directory, 'configuration.json');
    const input = join(directory, 'input.json');
    await writeFile(config, JSON.stringify(syntheticProcessingConfiguration), { mode: 0o600 });
    const profile = parseProcessingConfiguration(syntheticProcessingConfiguration)[0]!;
    const run = async (command: string, value: unknown, configFile = config) => {
      await writeFile(input, JSON.stringify(value), { mode: 0o600 });
      return execute(process.execPath, [commandPath, command, input], {
        env: {
          PATH: process.env.PATH,
          LEGAL_ADMIN_DATABASE_URL: address.toString(),
          LEGAL_PROCESSOR_CONFIG_FILE: configFile,
        },
        timeout: 10_000,
      });
    };
    const mutation = {
      operator: 'Synthetic privileged operator',
      firmId,
      profileId: profile.id,
      configurationSha256: profile.configurationSha256,
      active: true,
      expectedRevision: 0,
    };
    assert.deepEqual(JSON.parse((await run('revision', { firmId })).stdout), { revision: 0 });
    const granted = await run('set-profile', mutation);
    assert.equal(granted.stderr, '');
    assert.deepEqual(JSON.parse(granted.stdout), { revision: 1 });
    const unchanged = async () => {
      assert.deepEqual(JSON.parse((await run('revision', { firmId })).stdout), { revision: 1 });
      assert.equal(
        (
          await owner.query<{ count: number }>(
            'SELECT count(*)::integer AS count FROM workbench.processing_admin_audit',
          )
        ).rows[0]?.count,
        1,
      );
    };
    await writeFile(
      config,
      JSON.stringify({
        schemaVersion: 1,
        profiles: [
          { ...syntheticProcessingConfiguration.profiles[0], accountBinding: 'different-account' },
        ],
      }),
    );
    await assert.rejects(
      run('set-profile', { ...mutation, expectedRevision: 1 }),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        const failure = error as Error & { stderr: string; stdout: string };
        assert.equal(failure.stdout, '');
        assert.equal(
          failure.stderr,
          'Processing operation refused or unavailable. No policy change is implied.\n',
        );
        return true;
      },
    );
    await unchanged();
    const revoked = await run(
      'set-profile',
      { ...mutation, active: false, expectedRevision: 1 },
      join(directory, 'absent-config.json'),
    );
    assert.equal(revoked.stderr, '');
    assert.deepEqual(JSON.parse(revoked.stdout), { revision: 2 });
    await assert.rejects(run('set-profile', { ...mutation, active: false, expectedRevision: 1 }));
    const rows = await owner.query<{ active: boolean; revision: string }>(
      `SELECT p.active,r.revision FROM workbench.processing_profile_approvals p JOIN workbench.processing_policy_revisions r USING(firm_id)`,
    );
    assert.deepEqual(rows.rows, [{ active: false, revision: '2' }]);
    const audit = await owner.query<{
      operation: string;
      policy_revision: string;
      identifiers: { active: boolean; configurationSha256: string };
    }>(
      'SELECT operation,policy_revision,identifiers FROM workbench.processing_admin_audit ORDER BY policy_revision',
    );
    assert.deepEqual(
      audit.rows.map((row) => ({
        operation: row.operation,
        revision: row.policy_revision,
        active: row.identifiers.active,
        hash: row.identifiers.configurationSha256,
      })),
      [
        {
          operation: 'profile.active-set',
          revision: '1',
          active: true,
          hash: profile.configurationSha256,
        },
        {
          operation: 'profile.active-set',
          revision: '2',
          active: false,
          hash: profile.configurationSha256,
        },
      ],
    );
  },
);
