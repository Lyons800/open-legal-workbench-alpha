import { prepareLocalJournal } from '../infrastructure/postgres/local-thread-repository.js';
import { Pool } from 'pg';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import { migrate, WorkbenchRepository } from '../infrastructure/postgres/index.js';

import { DEVELOPMENT_PRINCIPAL_ID } from '../development-identity.js';
export { DEVELOPMENT_PRINCIPAL_ID } from '../development-identity.js';

/** Explicit developer setup only; the HTTP entry point never migrates or seeds. */
export async function prepareDevelopmentDatabase(
  connectionString: string,
  fresh: boolean,
  migrateOnly: boolean,
) {
  const pool = new Pool({ connectionString });
  try {
    await migrate(pool);
    const repository = new WorkbenchRepository(pool);
    if (fresh)
      await repository.bootstrapDevelopmentIdentity({
        id: DEVELOPMENT_PRINCIPAL_ID,
        firmId: '00000000-0000-4000-8000-000000000001',
        displayName: 'Local developer',
      });
    if (!migrateOnly && !(await repository.getPrincipal(DEVELOPMENT_PRINCIPAL_ID)))
      throw new Error(
        'This workspace has no active development identity. It will not be reseeded.',
      );
    await prepareApplicationRole(pool);
    if (process.env.LEGAL_SYNTHETIC_ANSWER_SOCKET?.startsWith('/')) await prepareLocalJournal(pool);
  } finally {
    await pool.end();
  }
  const applicationUrl = new URL(connectionString);
  applicationUrl.username = 'legal_workbench_app';
  return applicationUrl.toString();
}
