import { Pool } from 'pg';
import { prepareDevelopmentDatabase } from './dist/development/setup.js';

// Only this short-lived container has the OS identity accepted for owner access.
const connectionString = 'postgresql://postgres@localhost/postgres?host=/var/run/postgresql';
const owner = new Pool({ connectionString });
try {
  const { rows } = await owner.query("SELECT to_regnamespace('workbench') IS NULL AS fresh");
  await prepareDevelopmentDatabase(connectionString, rows[0].fresh, false);
} catch {
  console.error('Preview setup failed. Preserve the data volume and check the migration history.');
  process.exitCode = 1;
} finally {
  await owner.end();
}
