import { resolveCompositionSecrets } from '../infrastructure/configuration/secrets.js';
import { Pool } from 'pg';
import { inspectDatabasePreflight, preflightResult } from '../infrastructure/postgres/preflight.js';

import { applicationDatabaseUrl } from '../infrastructure/configuration/application-database.js';

/** Deliberately ignores admin credentials and refuses URL role/session overrides. */
export function preflightDatabaseUrl(env: NodeJS.ProcessEnv): string {
  return applicationDatabaseUrl(env.LEGAL_DATABASE_URL);
}

async function main(): Promise<void> {
  if (process.argv.length === 3 && process.argv[2] === '--help') {
    console.log(
      'Usage: pnpm self-host:preflight\nRead-only schema and application-role inspection using LEGAL_DATABASE_URL or LEGAL_DATABASE_URL_FILE. Does not establish installation readiness.',
    );
    return;
  }
  let pool: Pool | undefined;
  try {
    if (process.argv.length !== 2) throw new Error();
    const connectionString = preflightDatabaseUrl(
      await resolveCompositionSecrets(process.env, 'preflight'),
    );
    pool = new Pool({
      connectionString,
      max: 1,
      connectionTimeoutMillis: 3000,
      statement_timeout: 500,
      query_timeout: 1000,
      application_name: 'open-legal-workbench-preflight',
    });
    pool.on('error', () => {
      /* Values and database exceptions are never disclosed. */
    });
    const result = await inspectDatabasePreflight(pool);
    console.log(JSON.stringify(result));
    if (result.status !== 'compatible') process.exitCode = 1;
  } catch {
    console.log(JSON.stringify(preflightResult('unavailable')));
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}

if (import.meta.main)
  void main().catch(() => {
    process.exitCode = 1;
  });
