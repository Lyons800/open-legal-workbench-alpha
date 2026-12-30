import { Pool } from 'pg';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import { resolveCompositionSecrets } from '../infrastructure/configuration/secrets.js';

async function main(): Promise<void> {
  if (process.argv.length !== 2) throw new Error();
  const environment = await resolveCompositionSecrets(process.env, 'operator');
  const connectionString = environment.LEGAL_ADMIN_DATABASE_URL;
  if (!connectionString) throw new Error();
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 3000,
    application_name: 'legal-workbench-migration-operator',
  });
  pool.on('error', () => {
    console.error('Migration connection interrupted.');
    process.exitCode = 1;
  });
  try {
    await migrate(pool);
    await prepareApplicationRole(pool);
    console.log(
      'Migrations and constrained application role applied. No identities or matters were seeded.',
    );
  } catch {
    console.error('Migration refused or unavailable; database diagnostics were withheld.');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
void main().catch(() => {
  console.error('Explicit private migration operator configuration refused or unavailable.');
  process.exitCode = 1;
});
