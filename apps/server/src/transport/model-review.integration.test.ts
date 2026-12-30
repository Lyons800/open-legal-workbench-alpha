import { ReviewTables } from '../application/review-tables.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { Tasks } from '../application/tasks.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { Pool } from 'pg';
import { parseContract } from '@open-legal-workbench/contracts';
import { ModelReviews } from '../application/model-reviews.js';
import { Assessments } from '../application/assessments.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import { Reviews } from '../application/reviews.js';
import { Workbench } from '../application/workbench.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import { createHttpServer } from './http.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
type Fixture = Awaited<ReturnType<typeof createModelReviewFixture>>;

async function close(server: Server) {
  await new Promise<void>((accept, reject) => {
    server.close((error) => (error ? reject(error) : accept()));
    server.closeAllConnections();
  });
}

async function api(pool: Pool, f: Fixture, enabled: boolean, initialCookie = '') {
  // Reserve an OS-selected loopback port for the test application.
  const reservation = createServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  await close(reservation);
  const server = createHttpServer({
    reviewTables: new ReviewTables({ store: new ReviewTableRepository(pool) }),
    tasks: new Tasks({ store: new TaskRepository(pool) }),
    workbench: new Workbench({
      store: new WorkbenchRepository(pool),
      newId: randomUUID,
      now: () => new Date(),
      sha256,
    }),
    extractionFidelity: new ExtractionFidelity({ store: new ExtractionFidelityRepository(pool) }),
    reviews: new Reviews({ store: new ReviewRepository(pool) }),
    modelReviews: new ModelReviews({
      store: new ModelReviewRepository(pool),
      profiles: enabled ? [f.profile] : [],
      availableDispatchers: new Set(enabled ? [f.profile.id] : []),
    }),
    ingestions: new IngestionRepository(pool),
    authentication: new Authentication({
      repository: new IdentityRepository(pool),
      localDevelopmentPrincipalId: f.principal.id,
    }),
    authenticationMode: 'local-development',
    assessments: new Assessments({
      store: new AssessmentRepository(pool, {
        planDispatch: planAssessmentDispatch,
        decodeReceipt: decodeAssessmentResponse,
      }),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    publicOrigin: origin,
    secureCookies: false,
    allowedOrigins: new Set([origin]),
  });
  server.listen(address.port, '127.0.0.1');
  await once(server, 'listening');
  let cookie = initialCookie;
  const request = (path: string, body?: unknown, authenticated = true) =>
    fetch(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: origin,
        ...(cookie && authenticated ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(5000),
    });
  if (!cookie) {
    const login = await request('/api/auth/login', {});
    assert.equal(login.status, 200);
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  }
  return { request, cookie, close: () => close(server) };
}

function workerProcess(
  connectionString: string,
  profile: Fixture['profile'],
  endpoint: string,
  pause = '',
) {
  const { configurationSha256: _digest, ...descriptor } = profile;
  void _digest;
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('../test-support/model-review-process.js', import.meta.url))],
    {
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        LEGAL_TEST_MODEL_DATABASE_URL: connectionString,
        LEGAL_TEST_MODEL_PROFILE: JSON.stringify({ schemaVersion: 1, profiles: [descriptor] }),
        LEGAL_TEST_MODEL_LOOPBACK: endpoint,
        LEGAL_TEST_MODEL_PAUSE: pause,
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    },
  );
  child.stdout?.resume();
  child.stderr?.resume();
  let stopped = false;
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15000);
  const done = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>(
    (accept, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => {
        stopped = true;
        clearTimeout(timeout);
        accept({ code, signal });
      });
    },
  );
  const paused = new Promise<void>((accept, reject) => {
    child.on('message', (message: unknown) => {
      if (
        message &&
        typeof message === 'object' &&
        'boundary' in message &&
        message.boundary === pause
      )
        accept();
    });
    void done.then(() => reject(new Error('Synthetic worker exited before pause')), reject);
  });
  // Most normal workers never pause; keep their unused promise handled.
  void paused.catch(() => undefined);
  return {
    child,
    done,
    paused,
    async stop() {
      if (!stopped) {
        child.kill('SIGKILL');
        await done;
      }
    },
  };
}

test(
  'review HTTP and real worker processes preserve durable dispatch and receipt boundaries',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new Pool({ connectionString });
    const databaseName = `legal_model_execution_${randomUUID().replaceAll('-', '')}`;
    let owner: Pool | undefined;
    let application: Pool | undefined;
    let created = false;
    let apiServer: Awaited<ReturnType<typeof api>> | undefined;
    const children: ReturnType<typeof workerProcess>[] = [];
    let submissions = 0;
    let hang = false;
    const protocol = createServer((request, response) => {
      void (async () => {
        assert.equal(request.url, '/test-response');
        assert.equal(request.method, 'POST');
        let length = 0;
        const chunks: Buffer[] = [];
        for await (const part of request) {
          const chunk = Buffer.from(part as Uint8Array);
          length += chunk.length;
          assert.ok(length < 1_000_000);
          chunks.push(chunk);
        }
        const envelope: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        assert.ok(envelope && typeof envelope === 'object');
        submissions++;
        if (hang) return;
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end('{"ownedSyntheticResponse":true,"unvalidated":true}');
      })().catch(() => {
        response.destroy();
      });
    });
    protocol.listen(0, '127.0.0.1');
    await once(protocol, 'listening');
    const address = protocol.address();
    assert.ok(address && typeof address !== 'string');
    const endpoint = `http://127.0.0.1:${address.port}/test-response`;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const target = new URL(connectionString);
      target.pathname = `/${databaseName}`;
      owner = new Pool({ connectionString: target.toString(), max: 8 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      target.username = 'legal_workbench_app';
      const appConnection = target.toString();
      application = new Pool({ connectionString: appConnection, max: 8 });
      const repository = new ModelReviewRepository(application);
      const fixture = () => createModelReviewFixture(owner!, application!);
      const start = (f: Fixture, pause = '') => {
        const process = workerProcess(appConnection, f.profile, endpoint, pause);
        children.push(process);
        return process;
      };

      await t.test(
        'closed production capability cannot enqueue; enabled HTTP persists exact retries, private status and restart',
        async () => {
          const f = await fixture();
          const path = `/api/matters/${f.matter.id}/reviews/${f.review.id}/runs`;
          apiServer = await api(application!, f, false);
          assert.equal((await apiServer.request(path, f.input)).status, 503);
          const count = await owner!.query<{ count: number }>(
            'SELECT count(*)::integer AS count FROM workbench.model_review_runs',
          );
          assert.equal(count.rows[0]?.count, 0);
          await apiServer.close();
          apiServer = await api(application!, f, true);
          assert.equal((await apiServer.request(path, f.input, false)).status, 401);
          assert.equal(
            (await apiServer.request(path, { ...f.input, firmId: f.principal.firmId })).status,
            400,
          );
          const response = await apiServer.request(path, f.input);
          assert.equal(response.status, 202);
          const run = parseContract('model-review-run-response', await response.json()).run;
          const retry = await apiServer.request(path, f.input);
          assert.equal(retry.status, 202);
          assert.equal(
            parseContract('model-review-run-response', await retry.json()).run.id,
            run.id,
          );
          assert.equal(
            (
              await apiServer.request(path, {
                ...f.input,
                criteria: [{ id: 'changed', text: 'Changed criterion' }],
              })
            ).status,
            409,
          );
          const worker = start(f);
          assert.deepEqual(await worker.done, { code: 0, signal: null });
          const status = await apiServer.request(`${path}/${run.id}`);
          assert.equal(status.status, 200);
          const raw = await status.text();
          const recorded = parseContract('model-review-run-response', JSON.parse(raw)).run;
          assert.equal(recorded.phase, 'response-recorded');
          assert.equal(recorded.status, 'queued');
          for (const source of f.sources) assert.ok(!raw.includes(source.normalizedText));
          for (const field of [
            'manifest',
            'endpoint',
            'receipt',
            'body',
            'workerId',
            'fence',
            'lease',
            'usage',
            'budget',
          ])
            assert.ok(!raw.includes(`"${field}"`));
          const cookie = apiServer.cookie;
          await apiServer.close();
          apiServer = await api(application!, f, false, cookie);
          assert.equal(
            parseContract(
              'model-review-run-response',
              await (await apiServer.request(`${path}/${run.id}`)).json(),
            ).run.phase,
            'response-recorded',
          );
          assert.equal(
            parseContract('model-review-run-list', await (await apiServer.request(path)).json())
              .runs.length,
            1,
          );
          await apiServer.close();
          apiServer = undefined;
        },
      );

      await t.test(
        'processing/catalog removal still permits authorized cancellation; source revocation hides all status',
        async () => {
          const f = await fixture();
          const run = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input,
            f.profile,
          );
          assert.ok(run);
          await f.operator.setMatter(
            {
              firmId: f.principal.firmId,
              matterId: f.matter.id,
              principalId: f.principal.id,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Synthetic operator',
          );
          apiServer = await api(application!, f, false);
          const path = `/api/matters/${f.matter.id}/reviews/${f.review.id}/runs/${run.id}`;
          assert.equal((await apiServer.request(`${path}/cancel`, {})).status, 200);
          await owner!.query(
            'DELETE FROM workbench.document_access WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          assert.equal((await apiServer.request(path)).status, 404);
          assert.equal((await apiServer.request(`${path}/cancel`, {})).status, 404);
          await apiServer.close();
          apiServer = undefined;
        },
      );

      for (const boundary of ['claimed', 'intent', 'receipt'] as const)
        await t.test(
          `SIGKILL after ${boundary} recovers conservatively without duplicate inference`,
          async () => {
            const f = await fixture();
            const run = await repository.submit(
              f.principal.id,
              f.matter.id,
              f.review.id,
              f.input,
              f.profile,
            );
            assert.ok(run);
            const before = submissions;
            const crashed = start(f, boundary);
            await crashed.paused;
            crashed.child.kill('SIGKILL');
            assert.equal((await crashed.done).signal, 'SIGKILL');
            const afterCrash = submissions;
            await delay(1100);
            const recovered = start(f);
            assert.deepEqual(await recovered.done, { code: 0, signal: null });
            const status = await repository.get(f.principal.id, f.matter.id, f.review.id, run.id);
            assert.ok(status);
            if (boundary === 'intent') {
              assert.equal(status.phase, 'unknown');
              assert.equal(status.status, 'failed');
              assert.equal(submissions, before);
            } else {
              assert.equal(status.phase, 'response-recorded');
              assert.equal(status.status, 'queued');
              assert.equal(submissions, before + 1);
            }
            if (boundary === 'receipt') assert.equal(submissions, afterCrash);
            const noWork = start(f);
            assert.deepEqual(await noWork.done, { code: 0, signal: null });
            assert.equal(submissions, before + (boundary === 'intent' ? 0 : 1));
          },
        );

      await t.test(
        'kill after actual loopback disclosure but before a response yields unknown and retains its budget',
        async () => {
          const f = await fixture();
          const run = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input,
            f.profile,
          );
          assert.ok(run);
          hang = true;
          const before = submissions;
          const crashed = start(f);
          const deadline = Date.now() + 5000;
          while (submissions === before && Date.now() < deadline) await delay(10);
          assert.equal(submissions, before + 1);
          await crashed.stop();
          hang = false;
          await delay(1100);
          const recovered = start(f);
          assert.deepEqual(await recovered.done, { code: 0, signal: null });
          const status = await repository.get(f.principal.id, f.matter.id, f.review.id, run.id);
          assert.equal(status?.phase, 'unknown');
          assert.equal(status?.errorCode, 'DISPATCH_OUTCOME_UNKNOWN');
          assert.equal(submissions, before + 1);
          const holds = await owner!.query<{ amount_micros: string }>(
            'SELECT amount_micros FROM workbench.model_review_budget_reservations WHERE firm_id=$1',
            [f.principal.firmId],
          );
          assert.deepEqual(
            holds.rows.map((row) => row.amount_micros),
            ['100000'],
          );
        },
      );

      await t.test(
        'revoking uncited-source processing during a real request aborts locally and prevents receipt publication',
        async () => {
          const f = await fixture();
          const run = await repository.submit(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input,
            f.profile,
          );
          assert.ok(run);
          hang = true;
          const before = submissions;
          const active = start(f);
          const deadline = Date.now() + 5000;
          while (submissions === before && Date.now() < deadline) await delay(10);
          assert.equal(submissions, before + 1);
          await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: f.matter.id,
              documentVersionId: f.sources[1].documentVersionId,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned synthetic revocation',
          );
          assert.deepEqual(await active.done, { code: 0, signal: null });
          hang = false;
          const status = await repository.get(f.principal.id, f.matter.id, f.review.id, run.id);
          assert.equal(status?.status, 'cancelled');
          assert.equal(status?.phase, 'unknown');
          assert.equal(status?.errorCode, 'PROCESSING_DENIED');
          const retained = await owner!.query<{ receipts: number; holds: number }>(
            `SELECT (SELECT count(*)::integer FROM workbench.model_invocation_receipts q JOIN workbench.model_invocations i ON i.id=q.invocation_id WHERE i.run_id=$1) AS receipts,
          (SELECT count(*)::integer FROM workbench.model_review_budget_reservations WHERE firm_id=$2) AS holds`,
            [run.id, f.principal.firmId],
          );
          assert.deepEqual(retained.rows[0], { receipts: 0, holds: 1 });
          const recovered = start(f);
          assert.deepEqual(await recovered.done, { code: 0, signal: null });
          assert.equal(submissions, before + 1);
        },
      );
    } finally {
      await apiServer?.close();
      for (const child of children) await child.stop();
      await close(protocol);
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
    }
  },
);
