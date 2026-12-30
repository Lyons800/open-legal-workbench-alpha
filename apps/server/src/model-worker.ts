import { MatterAssistantRepository } from './infrastructure/postgres/matter-assistant-repository.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
  MatterAssistantResponsesTransport,
} from './infrastructure/models/matter-assistant.js';
import { MatterAssistantValidationWorker } from './application/matter-assistant-worker.js';
import type { PreparedMatterAssistant } from './application/matter-assistantports.js';
import { TableAssistanceRepository } from './infrastructure/postgres/table-assistance-repository.js';
import {
  planTableAssistanceDispatch,
  decodeTableAssistanceResponse,
  TableAssistanceResponsesTransport,
} from './infrastructure/models/table-assistance.js';
import { TableAssistanceValidationWorker } from './application/table-assistance-worker.js';
import type { PreparedTableAssistance } from './application/table-assistanceports.js';
import { resolveCompositionSecrets } from './infrastructure/configuration/secrets.js';
import { inspectDatabasePreflight } from './infrastructure/postgres/preflight.js';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { AssessmentValidationWorker } from './application/assessment-worker.js';
import { ModelReviewWorker } from './application/model-review-worker.js';
import {
  loadProcessingProfiles,
  tableAssistanceExecutionEnabled,
  matterAssistanceExecutionEnabled,
  assessmentDatabaseUrl,
} from './infrastructure/configuration/processing-profiles.js';
import { AssessmentRepository } from './infrastructure/postgres/assessment-repository.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
  OpenAIResponsesTransport,
} from './infrastructure/models/responses.js';

async function main(): Promise<void> {
  if (
    process.env.LEGAL_ASSESSMENT_WORKER_MODE !== '1' ||
    process.env.LEGAL_DEVELOPMENT_MODE !== undefined
  )
    throw new Error('An explicit assessment worker profile is required.');
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some((argument) => argument !== '--once'))
    throw new Error('Unknown assessment worker option.');
  const tableAssistanceEnabled = tableAssistanceExecutionEnabled(process.env);
  const matterAssistanceEnabled = matterAssistanceExecutionEnabled(process.env);
  const profiles = await loadProcessingProfiles(process.env);
  // An explicitly enabled table worker may reconcile removed profiles with an empty catalog.
  // It has no credentials or eligible dispatch in that mode.
  if (
    (!tableAssistanceEnabled && !matterAssistanceEnabled && !profiles.length) ||
    profiles.some((profile) => !profile.reviewBudget)
  )
    throw new Error('Assessment profiles need explicit budgets.');
  const environment = await resolveCompositionSecrets(
    process.env,
    'assessment',
    profiles.map((profile) => profile.credentialEnvironmentVariable),
  );
  const connectionString = assessmentDatabaseUrl(environment);
  const credentials = new Map<string, string>();
  for (const profile of profiles) {
    const key = environment[profile.credentialEnvironmentVariable];
    if (!key || !/^[\x21-\x7e]{1,4096}$/.test(key))
      throw new Error('A configured assessment credential is unavailable.');
    credentials.set(profile.id, key);
  }
  const leaseMs = Number(process.env.LEGAL_ASSESSMENT_LEASE_MS ?? 30000);
  const pollMs = Number(process.env.LEGAL_ASSESSMENT_POLL_MS ?? 500);
  if (!Number.isSafeInteger(pollMs) || pollMs < 50 || pollMs > 10000)
    throw new Error('Invalid assessment worker poll interval.');
  const pool = new Pool({
    connectionString,
    max: 4,
    connectionTimeoutMillis: 3000,
    statement_timeout: 10000,
    query_timeout: 12000,
    application_name: 'open-legal-workbench-assessment-worker',
  });
  pool.on('error', () =>
    console.error('The assessment worker database connection was interrupted.'),
  );
  const store = new AssessmentRepository(pool, {
    planDispatch: planAssessmentDispatch,
    decodeReceipt: decodeAssessmentResponse,
  });
  const workerId = `assessment-${randomUUID()}`;
  const dispatch = new ModelReviewWorker({
    store,
    profiles,
    transport: new OpenAIResponsesTransport({
      profiles,
      credentialFor: (profile) => credentials.get(profile.id)!,
    }),
    workerId,
    leaseMs,
  });
  const validation = new AssessmentValidationWorker({
    store,
    profiles,
    decodeReceipt: decodeAssessmentResponse,
    workerId,
    leaseMs,
  });
  const tableStore = tableAssistanceEnabled
    ? new TableAssistanceRepository(pool, {
        planDispatch: planTableAssistanceDispatch,
        decodeReceipt: decodeTableAssistanceResponse,
      })
    : undefined;
  const tableDispatch = tableStore
    ? new ModelReviewWorker<PreparedTableAssistance>({
        store: tableStore,
        profiles,
        workerId,
        leaseMs,
        transport: new TableAssistanceResponsesTransport({
          profiles,
          credentialFor: (profile) => credentials.get(profile.id)!,
        }),
      })
    : undefined;
  const tableValidation = tableStore
    ? new TableAssistanceValidationWorker({
        store: tableStore,
        profiles,
        workerId,
        leaseMs,
        decodeReceipt: decodeTableAssistanceResponse,
      })
    : undefined;
  const matterStore = matterAssistanceEnabled
    ? new MatterAssistantRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      })
    : undefined;
  const matterDispatch = matterStore
    ? new ModelReviewWorker<PreparedMatterAssistant>({
        store: matterStore,
        profiles,
        workerId,
        leaseMs,
        transport: new MatterAssistantResponsesTransport({
          profiles,
          credentialFor: (p) => credentials.get(p.id)!,
        }),
      })
    : undefined;
  const matterValidation = matterStore
    ? new MatterAssistantValidationWorker({
        store: matterStore,
        profiles,
        workerId,
        leaseMs,
        decodeReceipt: decodeMatterAssistantResponse,
      })
    : undefined;
  // Rotate after every attempt so one queue's sustained traffic cannot starve another queue.
  const ticks = [
    () => validation.tick(),
    () => dispatch.tick(),
    ...(matterValidation && matterDispatch
      ? [() => matterValidation.tick(), () => matterDispatch.tick()]
      : []),
    ...(tableValidation && tableDispatch
      ? [() => tableValidation.tick(), () => tableDispatch.tick()]
      : []),
  ];
  let nextTick = 0;
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    // Upgrade operators still quiesce every old process before changing the schema.
    if ((await inspectDatabasePreflight(pool)).status !== 'compatible')
      throw new Error('Assessment worker database schema unavailable.');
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
    if (identity.rows[0]?.safe !== true) throw new Error('Unsafe assessment database role.');
    await pool.query('SELECT 1 FROM workbench.assessment_contexts LIMIT 0');
    if (tableAssistanceEnabled)
      await pool.query('SELECT 1 FROM workbench.table_assistance_runs LIMIT 0');
    if (matterAssistanceEnabled)
      await pool.query('SELECT 1 FROM workbench.matter_assistant_runs LIMIT 0');
    console.log('Assessment worker started.');
    let unavailable = false;
    while (!stopping) {
      try {
        let worked = false;
        for (let attempt = 0; attempt < ticks.length && !worked && !stopping; attempt++) {
          const tick = ticks[nextTick]!;
          nextTick = (nextTick + 1) % ticks.length;
          worked = await tick();
        }
        unavailable = false;
        if (!worked && !stopping && !args.includes('--once')) await delay(pollMs);
      } catch {
        if (!unavailable)
          console.error('The assessment worker could not process its durable queue.');
        unavailable = true;
        if (args.includes('--once')) {
          process.exitCode = 1;
          break;
        }
        if (!stopping) await delay(pollMs);
      }
      if (args.includes('--once')) break;
    }
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await pool.end();
    credentials.clear();
  }
}
void main().catch(() => {
  console.error(
    'Assessment worker refused or unavailable. Check its explicit configuration and migration status.',
  );
  process.exitCode = 1;
});
