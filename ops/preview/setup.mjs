import { issueOperatorCode, prepareAccounts } from './dist/development/account-setup.js';
import { Pool } from 'pg';
import { prepareDevelopmentDatabase } from './dist/development/setup.js';

// Only this short-lived container has the OS identity accepted for owner access.
const connectionString = 'postgresql://postgres@localhost/postgres?host=/var/run/postgresql';
const owner = new Pool({ connectionString });
try {
  const [, , command, email] = process.argv;
  if ((command === 'code' && !email) || (command === 'recover' && email)) {
    // Only an explicit operator invocation writes a code to the terminal.
    process.stdout.write((await issueOperatorCode(owner, email)) + '\n');
  } else if (command) {
    throw new Error('Unsupported setup command.');
  } else {
    const { rows } = await owner.query("SELECT to_regnamespace('workbench') IS NULL AS fresh");
    await prepareDevelopmentDatabase(connectionString, rows[0].fresh, false);
    await prepareAccounts(owner);
  }
} catch {
  console.error(
    'Could not complete setup. Check that the database is running and the requested account state matches.',
  );
  process.exitCode = 1;
} finally {
  await owner.end();
}
