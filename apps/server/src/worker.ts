import { drainIngestionLanes } from './application/ingestion-lanes.js';
import {
  createProfiledIngestionPolicy,
  type IntakeFailureIntent,
  type ProfiledIngestionResult,
} from './application/pdf-ingestion-policy.js';
import { readConfiguredPdfIntake } from './infrastructure/documents/configured-pdf-intake.js';
import { PdfIngestionRepository } from './infrastructure/postgres/pdf-ingestion-repository.js';
import { SourceSearch } from './application/source-search.js';
import { SourceSearchRepository } from './infrastructure/postgres/source-search-repository.js';
import { inspectDatabasePreflight } from './infrastructure/postgres/preflight.js';
import { assertReleaseProfile } from './infrastructure/configuration/release-profile.js';
import { resolveCompositionSecrets } from './infrastructure/configuration/secrets.js';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { Pool } from 'pg';
import { IngestionWorker } from './application/ingestion-worker.js';
import { createDocumentExtractor } from './infrastructure/documents/extractor.js';
import { IngestionRepository } from './infrastructure/postgres/ingestion-repository.js';
import { assertNoModelCredentials } from './infrastructure/configuration/processing-profiles.js';

import { parserProfile } from './infrastructure/documents/parser-sandbox.js';

async function main(): Promise<void> {
  // Worker identity comes from queued subjects, not OIDC/provider credentials in this process.
  assertNoModelCredentials(process.env);
  const environment = await resolveCompositionSecrets(process.env, 'ingestion');
  assertReleaseProfile(environment);
  const development = environment.LEGAL_DEVELOPMENT_MODE === '1';
  if (!development && environment.LEGAL_WORKER_MODE !== '1')
    throw new Error(
      'Set the explicit worker deployment profile or use the local development launcher.',
    );
  const extract = await (async () => {
    try {
      const selected = createDocumentExtractor(parserProfile(environment, development));
      // Prove setup before opening the queue; never fall back to the development parser.
      await selected(Buffer.from('Parser startup check.'), 'text/plain');
      return selected;
    } catch {
      console.error('The extraction worker parser isolation profile is unavailable.');
      process.exit(1);
    }
  })();
  const connectionString = environment.LEGAL_DATABASE_URL;
  if (!connectionString)
    throw new Error('An extraction worker database must be explicitly configured.');
  let address: URL;
  try {
    address = new URL(connectionString);
  } catch {
    throw new Error('The extraction worker database URL is invalid.');
  }
  const socketHost = address.searchParams.get('host');
  if (
    !['postgres:', 'postgresql:'].includes(address.protocol) ||
    (development &&
      (address.hostname !== 'localhost' ||
        address.username !== 'legal_workbench_app' ||
        !socketHost?.startsWith('/')))
  )
    throw new Error('The extraction worker database does not match its explicit profile.');
  if (process.argv.slice(2).some((argument) => argument !== '--once'))
    throw new Error('Unknown worker option');
  const once = process.argv.includes('--once');
  const leaseMs = Number(environment.LEGAL_INGESTION_LEASE_MS ?? 30_000);
  const pollMs = Number(environment.LEGAL_INGESTION_POLL_MS ?? 500);
  if (!Number.isSafeInteger(pollMs) || pollMs < 50 || pollMs > 10_000)
    throw new Error('Invalid worker poll interval');
  const pool = new Pool({
    connectionString,
    max: 3,
    connectionTimeoutMillis: 3000,
    statement_timeout: 10_000,
    query_timeout: 12_000,
    application_name: 'open-legal-workbench-ingestion-worker',
  });
  pool.on('error', () => {
    console.error('The extraction worker database connection was interrupted.');
  });
  const worker = new IngestionWorker({
    store: new IngestionRepository(pool),
    extract,
    workerId: `ingestion-${randomUUID()}`,
    leaseMs,
  });
  const { intake: configuredPdf } = await readConfiguredPdfIntake(environment);
  const pdfWorker = configuredPdf
    ? new IngestionWorker<ProfiledIngestionResult, IntakeFailureIntent>({
        store: new PdfIngestionRepository(pool, configuredPdf.runtime, 'pdf-only'),
        ...createProfiledIngestionPolicy({
          legacyExtract: extract,
          pdfRuntime: configuredPdf.runtime,
        }),
        workerId: 'pdf-' + process.pid,
      })
    : null;
  const sourceSearch = new SourceSearch({ store: new SourceSearchRepository(pool) });
  let stopping = false;
  const stop = () => {
    stopping = true;
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    if (
      environment.LEGAL_RELEASE_PROFILE !== undefined &&
      (await inspectDatabasePreflight(pool)).status !== 'compatible'
    )
      throw new Error('Release database unavailable.');
    await pool.query('SELECT 1 FROM workbench.ingestion_jobs LIMIT 0');
    console.log('Document extraction worker started.');
    if (stopping) return;
    const legacyLane = async () => {
      let unavailable = false;
      let indexUnavailable = false;
      do {
        try {
          const worked = await worker.tick();
          unavailable = false;
          // Projection failures never change an already committed extraction outcome.
          // One source per tick keeps indexing/backfill bounded alongside ingestion.
          let indexed = false;
          try {
            indexed = await sourceSearch.rebuildNext();
            indexUnavailable = false;
          } catch {
            if (!indexUnavailable)
              console.error('The content search projection could not be refreshed.');
            indexUnavailable = true;
            if (once) process.exitCode = 1;
          }
          if (!worked && !indexed && !once && !stopping) await delay(pollMs);
        } catch {
          // No original text, credentials, parser stderr, SQL parameters or raw diagnostics are logged.
          if (!unavailable)
            console.error('The extraction worker could not process its durable queue.');
          unavailable = true;
          if (once) {
            process.exitCode = 1;
            break;
          }
          if (!stopping) await delay(pollMs);
        }
      } while (!once && !stopping);
    };
    const lanes = [legacyLane];
    if (pdfWorker) {
      lanes.push(async () => {
        let unavailable = false;
        do {
          try {
            const worked = await pdfWorker.tick();
            unavailable = false;
            if (!worked && !once && !stopping) await delay(pollMs);
          } catch {
            if (!unavailable) console.error('The PDF ingestion worker could not run its queue.');
            unavailable = true;
            if (once) {
              process.exitCode = 1;
              break;
            }
            if (!stopping) await delay(pollMs);
          }
        } while (!once && !stopping);
      });
    }
    await drainIngestionLanes(lanes, () => {
      stopping = true;
    });
  } catch {
    console.error(
      'The extraction worker could not open its durable queue. Apply migrations explicitly.',
    );
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
    await pool.end();
  }
}
void main().catch(() => {
  console.error('The extraction worker refused or could not load its explicit configuration.');
  process.exitCode = 1;
});
