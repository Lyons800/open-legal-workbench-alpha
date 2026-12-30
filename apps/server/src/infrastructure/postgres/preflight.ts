import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { MIGRATION_MANIFEST, CURRENT_SCHEMA_VERSION } from './migrate.js';
import {
  ApplicationRoleRefused,
  assertApplicationRoleReady,
  assertApplicationRoleSession,
} from './application-role.js';

export const MIGRATION_MANIFEST_SHA256 = createHash('sha256')
  .update(JSON.stringify(MIGRATION_MANIFEST))
  .digest('hex');

/** Exact full history: latest-version checks cannot detect gaps, renamed or changed migrations. */
export function matchesMigrationManifest(rows: unknown): boolean {
  return (
    Array.isArray(rows) &&
    rows.length === MIGRATION_MANIFEST.length &&
    MIGRATION_MANIFEST.every((expected, index) => {
      const row: unknown = rows[index];
      if (typeof row !== 'object' || row === null || !expected) return false;
      const value = row as Record<string, unknown>;
      return (
        Object.keys(value).sort().join(',') === 'name,sha256,version' &&
        value.version === expected.version &&
        value.name === expected.name &&
        value.sha256 === expected.sha256
      );
    })
  );
}

type PreflightStatus = 'compatible' | 'schema-incompatible' | 'role-refused' | 'unavailable';
export interface DatabasePreflight {
  readonly schemaVersion: 1;
  readonly kind: 'self-host-database-preflight';
  readonly status: PreflightStatus;
  readonly expectedSchemaVersion: number;
  readonly expectedMigrationManifestSha256: string;
}

export function preflightResult(status: PreflightStatus): DatabasePreflight {
  return {
    schemaVersion: 1,
    kind: 'self-host-database-preflight',
    status,
    expectedSchemaVersion: CURRENT_SCHEMA_VERSION,
    expectedMigrationManifestSha256: MIGRATION_MANIFEST_SHA256,
  };
}

/** Snapshot-only inspection. No migration, provisioning, grants, discovery or application reads. */
export async function inspectDatabasePreflight(
  pool: Pool,
  options: { readonly signal?: AbortSignal } = {},
): Promise<DatabasePreflight> {
  let client: PoolClient | undefined;
  let discard = false;
  let released = false;
  const abort = () => {
    if (client && !released) {
      released = true;
      client.release(true);
    }
  };
  try {
    if (options.signal?.aborted) return preflightResult('unavailable');
    client = await pool.connect();
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) {
      abort();
      return preflightResult('unavailable');
    }
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await client.query("SET LOCAL statement_timeout = '500ms'");
    await client.query('SET LOCAL search_path = pg_catalog');
    await client.query("SET LOCAL lock_timeout = '250ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '3000ms'");
    try {
      await assertApplicationRoleSession(client);
    } catch (error) {
      if (error instanceof ApplicationRoleRefused) return preflightResult('role-refused');
      throw error;
    }
    const ledger = await client.query<{ exists: boolean }>(
      "SELECT to_regclass('workbench.schema_migrations') IS NOT NULL AS exists",
    );
    if (ledger.rows[0]?.exists !== true) return preflightResult('schema-incompatible');
    const history = await client.query(
      `SELECT version,
        CASE WHEN octet_length(name) <= 128 THEN name ELSE NULL END AS name,
        CASE WHEN octet_length(sha256) = 64 THEN sha256 ELSE NULL END AS sha256
       FROM workbench.schema_migrations ORDER BY version LIMIT $1`,
      [MIGRATION_MANIFEST.length + 1],
    );
    if (!matchesMigrationManifest(history.rows)) return preflightResult('schema-incompatible');
    try {
      await assertApplicationRoleReady(client);
    } catch (error) {
      if (error instanceof ApplicationRoleRefused) return preflightResult('role-refused');
      throw error;
    }
    return preflightResult(options.signal?.aborted ? 'unavailable' : 'compatible');
  } catch {
    return preflightResult('unavailable');
  } finally {
    if (client && !released) {
      try {
        await client.query('ROLLBACK');
      } catch {
        discard = true;
      }
      if (!released) client.release(discard);
    }
    options.signal?.removeEventListener('abort', abort);
  }
}
