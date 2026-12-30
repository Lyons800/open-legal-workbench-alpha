/** Test-only process composition. Never imported by production compositions or configuration. */
import { Pool } from 'pg';
import { ModelReviewWorker } from '../application/model-review-worker.js';
import type {
  ModelReviewWorkerStore,
  ModelReviewTransport,
} from '../application/model-reviewports.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { parseProcessingConfiguration } from '../processing-configuration.js';

async function main() {
  const connectionString = process.env.LEGAL_TEST_MODEL_DATABASE_URL;
  const rawProfile = process.env.LEGAL_TEST_MODEL_PROFILE;
  const endpoint = process.env.LEGAL_TEST_MODEL_LOOPBACK;
  const boundary = process.env.LEGAL_TEST_MODEL_PAUSE;
  if (!connectionString || !rawProfile || !endpoint || !process.send)
    throw new Error('Test-only composition unavailable.');
  const address = new URL(connectionString);
  const target = new URL(endpoint);
  if (
    !['postgres:', 'postgresql:'].includes(address.protocol) ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname) ||
    address.username !== 'legal_workbench_app' ||
    !/^\/legal_model_execution_[a-f0-9]{32}$/.test(address.pathname) ||
    target.protocol !== 'http:' ||
    target.hostname !== '127.0.0.1' ||
    target.pathname !== '/test-response' ||
    target.search ||
    target.hash ||
    target.username ||
    target.password
  )
    throw new Error('Test-only connection refused.');
  const profiles = parseProcessingConfiguration(JSON.parse(rawProfile));
  const pool = new Pool({
    connectionString,
    max: 3,
    connectionTimeoutMillis: 3000,
    statement_timeout: 5000,
  });
  pool.on('error', () => {
    process.exitCode = 1;
  });
  const repository = new ModelReviewRepository(pool);
  const pause = async (point: string) => {
    if (boundary !== point) return;
    process.send?.({ boundary: point });
    await new Promise<void>(() => {
      setInterval(() => undefined, 1000);
    });
  };
  const store: ModelReviewWorkerStore = {
    async claim(...args) {
      const lease = await repository.claim(...args);
      if (lease) await pause('claimed');
      return lease;
    },
    async prepareDispatch(...args) {
      const work = await repository.prepareDispatch(...args);
      if (work) await pause('intent');
      return work;
    },
    heartbeat: (...args) => repository.heartbeat(...args),
    async storeReceipt(...args) {
      const stored = await repository.storeReceipt(...args);
      if (stored) await pause('receipt');
      return stored;
    },
    parkResponse: (...args) => repository.parkResponse(...args),
    fail: (...args) => repository.fail(...args),
  };
  const transport: ModelReviewTransport = {
    async dispatch(request, signal) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: request.body,
        redirect: 'error',
        signal,
      });
      if (!response.ok || !response.body) throw new Error('Synthetic protocol unavailable.');
      return { body: response.body };
    },
  };
  try {
    await new ModelReviewWorker({
      store,
      profiles,
      transport,
      workerId: `test-process-${process.pid}`,
      leaseMs: 1000,
      heartbeatMs: 250,
    }).tick();
    process.send({ done: true });
  } finally {
    await pool.end();
    process.disconnect?.();
  }
}

void main().catch(() => {
  process.exitCode = 1;
});
