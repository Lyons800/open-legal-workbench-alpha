import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { parseContract } from '@open-legal-workbench/contracts';
import { CandidatePreparationWorker } from '../application/candidate-worker.js';
import { CandidateRepository } from '../infrastructure/postgres/candidate-repository.js';
import { migrate } from '../infrastructure/postgres/index.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import {
  createCandidateFixture,
  createSyntheticCandidateOutput,
} from '../test-support/candidates.js';
import {
  startCandidateHttp as start,
  candidateHttpProfile as profile,
} from '../test-support/candidate-http.js';
test(
  'candidate HTTP operations preserve identity, exact versions, current authorization and private bytes',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the owned disposable PostgreSQL controller');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_candidate_http_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      application: pg.Pool | undefined,
      created = false;
    const apis: Awaited<ReturnType<typeof start>>[] = [];
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 5 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      application = new pg.Pool({ connectionString: address.toString(), max: 5 });
      const f = await createCandidateFixture(owner, application);
      const api = await start(application, f.principal.id, profile);
      apis.push(api);
      const path = `/api/matters/${f.matter.id}/reviews/${f.review.id}/candidate-preparations`;
      const safeError = async (response: Response, status: number, code: string) => {
        assert.equal(response.status, status);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const text = await response.text();
        assert.ok(
          !/Owned replacement|Owned candidate journal|Traceback|SELECT|postgresql:|synthetic\/not-executed/.test(
            text,
          ),
        );
        assert.equal((JSON.parse(text) as { error: { code: string } }).error.code, code);
      };
      let runId = '';
      await t.test(
        'authenticated exact request enqueues once and returns bounded metadata',
        async () => {
          const empty = await api.request(`${path}/workspace`);
          assert.equal(empty.status, 200);
          assert.deepEqual(
            parseContract('candidate-workspace-response', await empty.json()).workspace,
            {
              reviewId: f.review.id,
              executionEnabled: true,
              runs: [],
            },
          );
          const response = await api.request(path, 'POST', true, f.input);
          assert.equal(response.status, 202);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const { run } = parseContract('candidate-run-response', await response.json());
          runId = run.id;
          assert.equal(run.status, 'queued');
          assert.equal(run.phase, 'queued');
          const retry = await api.request(path, 'POST', true, f.input);
          assert.equal(retry.status, 202);
          assert.deepEqual(parseContract('candidate-run-response', await retry.json()).run, run);
          const list = await api.request(path);
          assert.equal(list.status, 200);
          assert.deepEqual(parseContract('candidate-run-list', await list.json()).runs, [run]);
          const workspace = await api.request(`${path}/workspace`);
          assert.equal(workspace.status, 200);
          assert.equal(workspace.headers.get('cache-control'), 'no-store');
          assert.deepEqual(
            parseContract('candidate-workspace-response', await workspace.json()).workspace,
            {
              reviewId: f.review.id,
              executionEnabled: true,
              runs: [run],
            },
          );
          await safeError(
            await api.request(path, 'POST', true, {
              ...f.input,
              replacementSha256: 'e'.repeat(64),
            }),
            409,
            'CANDIDATE_CONFLICT',
          );
          await safeError(await api.request(`${path}/${runId}/inspection`), 404, 'NOT_FOUND');
        },
      );
      await t.test(
        'rejects identity, origin, extra fields, oversized input and unsupported routes',
        async () => {
          await safeError(await api.request(path, 'POST', false, f.input), 401, 'UNAUTHENTICATED');
          const denied = await api.request(
            path,
            'POST',
            true,
            f.input,
            'https://untrusted.example',
          );
          assert.equal(denied.status, 403);
          assert.equal(
            (await api.request(path, 'POST', true, { ...f.input, originalBytes: 'private' }))
              .status,
            400,
          );
          assert.equal(
            (await api.request(path, 'POST', true, { ...f.input, extra: 'x'.repeat(9000) })).status,
            413,
          );
          for (const suffix of [
            '?extra=1',
            '/',
            `/${runId}/original`,
            `/${runId}/download`,
            '/invalid',
          ])
            await safeError(await api.request(path + suffix), 404, 'NOT_FOUND');
          await safeError(await api.request(`${path}/${runId}`, 'DELETE'), 405, 'METHOD');
          await safeError(await api.request(`${path}/workspace`, 'POST'), 405, 'METHOD');
          await safeError(await api.request(`${path}/workspace?extra=1`), 404, 'NOT_FOUND');
          await safeError(
            await api.request(`${path}/workspace`, 'GET', false),
            401,
            'UNAUTHENTICATED',
          );
          const foreign = await createCandidateFixture(owner!, application!);
          const foreignPath = `/api/matters/${foreign.matter.id}/reviews/${foreign.review.id}/candidate-preparations`;
          await safeError(await api.request(foreignPath), 404, 'NOT_FOUND');
          await safeError(await api.request(`${foreignPath}/workspace`), 404, 'NOT_FOUND');
          await safeError(
            await api.request(foreignPath, 'POST', true, foreign.input),
            404,
            'NOT_FOUND',
          );
          await safeError(
            await api.request(path, 'POST', true, {
              ...f.input,
              operationId: randomUUID(),
              expectedReviewRevision: 0,
            }),
            409,
            'INPUT_CHANGED',
          );
        },
      );
      await t.test(
        'disabled preparation retains authorized status and cancellation history',
        async () => {
          const disabled = await start(application!, f.principal.id);
          apis.push(disabled);
          const workspace = await disabled.request(`${path}/workspace`);
          assert.equal(workspace.status, 200);
          const current = parseContract(
            'candidate-workspace-response',
            await workspace.json(),
          ).workspace;
          assert.equal(current.executionEnabled, false);
          assert.equal(current.reviewId, f.review.id);
          assert.equal(current.runs[0]?.id, runId);
          await safeError(
            await disabled.request(path, 'POST', true, { ...f.input, operationId: randomUUID() }),
            503,
            'CANDIDATE_UNAVAILABLE',
          );
          assert.equal((await disabled.request(`${path}/${runId}`)).status, 200);
          const cancelled = await disabled.request(`${path}/${runId}/cancel`, 'POST');
          assert.equal(cancelled.status, 200);
          assert.equal(
            parseContract('candidate-run-response', await cancelled.json()).run.status,
            'cancelled',
          );
          const replay = await disabled.request(path, 'POST', true, f.input);
          assert.equal(replay.status, 202);
          assert.equal(
            parseContract('candidate-run-response', await replay.json()).run.status,
            'cancelled',
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, f.principal.id],
          );
          for (const suffix of ['', '/workspace', `/${runId}`, `/${runId}/inspection`])
            await safeError(await api.request(path + suffix), 404, 'NOT_FOUND');
          await safeError(await disabled.request(`${path}/workspace`), 404, 'NOT_FOUND');
          await safeError(await api.request(path, 'POST', true, f.input), 404, 'NOT_FOUND');
          await safeError(await disabled.request(path, 'POST', true, f.input), 404, 'NOT_FOUND');
          await safeError(await api.request(`${path}/${runId}/cancel`, 'POST'), 404, 'NOT_FOUND');
        },
      );
      await t.test(
        'an unconfirmed enqueue can recover its exact operation after execution is disabled, including completed inspection',
        async () => {
          const recovered = await createCandidateFixture(owner!, application!);
          const enabled = await start(application!, recovered.principal.id, profile);
          const disabled = await start(application!, recovered.principal.id);
          apis.push(enabled, disabled);
          const target = `/api/matters/${recovered.matter.id}/reviews/${recovered.review.id}/candidate-preparations`;
          const lost = await enabled.request(target, 'POST', true, recovered.input);
          assert.equal(lost.status, 202);
          // Discard the accepted response; recovery must use the retained exact operation, not enqueue another one.
          await lost.body?.cancel();
          const persisted = await owner!.query<{ id: string }>(
            'SELECT id FROM workbench.candidate_preparations WHERE review_id=$1 AND principal_id=$2 AND operation_id=$3',
            [recovered.review.id, recovered.principal.id, recovered.input.operationId],
          );
          assert.equal(persisted.rowCount, 1);
          const id = persisted.rows[0]!.id;
          const retry = await disabled.request(target, 'POST', true, recovered.input);
          assert.equal(retry.status, 202);
          assert.equal(parseContract('candidate-run-response', await retry.json()).run.id, id);
          await safeError(
            await disabled.request(target, 'POST', true, {
              ...recovered.input,
              replacementSha256: 'f'.repeat(64),
            }),
            409,
            'CANDIDATE_CONFLICT',
          );
          await safeError(
            await disabled.request(target, 'POST', true, {
              ...recovered.input,
              operationId: randomUUID(),
            }),
            503,
            'CANDIDATE_UNAVAILABLE',
          );
          const worker = new CandidatePreparationWorker({
            store: new CandidateRepository(application!),
            profile,
            workerId: `owned-http-recovery-${randomUUID()}`,
            prepare: (work) => Promise.resolve(createSyntheticCandidateOutput(work)),
          });
          try {
            assert.equal(await worker.tick(), true);
          } finally {
            worker.stop();
          }
          const complete = await disabled.request(target, 'POST', true, recovered.input);
          assert.equal(complete.status, 202);
          const run = parseContract('candidate-run-response', await complete.json()).run;
          assert.equal(run.id, id);
          assert.equal(run.status, 'completed');
          const inspection = await disabled.request(`${target}/${id}/inspection`);
          assert.equal(inspection.status, 200);
          const candidate = parseContract(
            'candidate-inspection-response',
            await inspection.json(),
          ).candidate;
          assert.equal(candidate.runId, id);
          assert.equal(candidate.approval, 'unapproved');
          const counts = await owner!.query<{
            preparations: number;
            queued: number;
            committed: number;
          }>(
            `SELECT
          (SELECT count(*)::int FROM workbench.candidate_preparations WHERE review_id=$1) AS preparations,
          (SELECT count(*)::int FROM workbench.outbox WHERE aggregate_id=$2 AND event_type='candidate.queued') AS queued,
          (SELECT count(*)::int FROM workbench.outbox WHERE aggregate_id=$2 AND event_type='candidate.committed') AS committed`,
            [recovered.review.id, id],
          );
          assert.deepEqual(counts.rows[0], { preparations: 1, queued: 1, committed: 1 });
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [recovered.sources[1].documentVersionId, recovered.principal.id],
          );
          await safeError(
            await disabled.request(target, 'POST', true, recovered.input),
            404,
            'NOT_FOUND',
          );
          await safeError(await disabled.request(`${target}/${id}/inspection`), 404, 'NOT_FOUND');
        },
      );
    } finally {
      await Promise.all(apis.map((api) => api.close()));
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
    }
  },
);
