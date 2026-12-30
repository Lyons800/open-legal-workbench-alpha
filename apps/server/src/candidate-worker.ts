import { resolveCompositionSecrets } from './infrastructure/configuration/secrets.js';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { CandidatePreparationWorker } from './application/candidate-worker.js';
import { loadCandidateProfile } from './candidate-configuration.js';
import { CandidateRepository } from './infrastructure/postgres/candidate-repository.js';
import { prepareConfinedCandidate } from './infrastructure/documents/candidate-adapter.js';
import {
  assertNoModelCredentials,
  assessmentDatabaseUrl,
} from './infrastructure/configuration/processing-profiles.js';

async function main(): Promise<void> {
  assertNoModelCredentials(process.env);
  if (
    process.env.LEGAL_CANDIDATE_WORKER_MODE !== '1' ||
    process.env.LEGAL_DEVELOPMENT_MODE !== undefined
  )
    throw new Error('An explicit experimental candidate worker profile is required.');
  const environment = await resolveCompositionSecrets(process.env, 'candidate');
  const profile = await loadCandidateProfile(environment);
  if (!profile) throw new Error('An explicit pinned candidate configuration is required.');
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((arg) => arg !== '--once'))
    throw new Error('Unknown candidate worker option.');
  const pollMs = Number(process.env.LEGAL_CANDIDATE_POLL_MS ?? 500);
  const leaseMs = Number(process.env.LEGAL_CANDIDATE_LEASE_MS ?? 30_000);
  if (!Number.isSafeInteger(pollMs) || pollMs < 50 || pollMs > 10_000)
    throw new Error('Invalid candidate poll interval.');
  const pool = new Pool({
    connectionString: assessmentDatabaseUrl(environment),
    max: 3,
    connectionTimeoutMillis: 3000,
    statement_timeout: 10_000,
    query_timeout: 12_000,
    application_name: 'open-legal-workbench-candidate-worker',
  });
  pool.on('error', () =>
    console.error('The candidate worker database connection was interrupted.'),
  );
  const worker = new CandidatePreparationWorker({
    store: new CandidateRepository(pool),
    profile,
    prepare: prepareConfinedCandidate,
    workerId: `candidate-${randomUUID()}`,
    leaseMs,
  });
  let stopping = false;
  const stop = () => {
    stopping = true;
    worker.stop();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    const identity = await pool.query<{ safe: boolean }>(`
      SELECT current_user='legal_workbench_app' AND session_user='legal_workbench_app'
        AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
        AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=r.oid)
        AND NOT EXISTS (SELECT 1 FROM pg_database WHERE datname=current_database() AND datdba=r.oid)
        AND NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='workbench' AND nspowner=r.oid)
        AND NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='workbench' AND c.relowner=r.oid)
        AND NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='workbench' AND p.proowner=r.oid)
        AND NOT has_schema_privilege(current_user,'workbench','CREATE') AS safe
      FROM pg_roles r WHERE rolname=current_user`);
    if (identity.rows[0]?.safe !== true) throw new Error('Unsafe candidate database role.');
    await pool.query('SELECT 1 FROM workbench.candidate_preparations LIMIT 0');
    console.log('Experimental unapproved-candidate worker started.');
    let unavailable = false;
    do {
      try {
        const worked = await worker.tick();
        unavailable = false;
        if (!worked && !args.includes('--once') && !stopping) await delay(pollMs);
      } catch {
        if (!unavailable)
          console.error('The candidate worker could not process its durable queue.');
        unavailable = true;
        if (args.includes('--once')) {
          process.exitCode = 1;
          break;
        }
        if (!stopping) await delay(pollMs);
      }
    } while (!args.includes('--once') && !stopping);
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    worker.stop();
    await pool.end();
  }
}
try {
  await main();
} catch {
  console.error('The candidate worker could not start its explicit experimental profile.');
  process.exitCode = 1;
}
