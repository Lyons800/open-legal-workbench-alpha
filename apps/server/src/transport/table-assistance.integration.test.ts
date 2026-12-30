import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer as createSocketServer } from 'node:net';
import { createServer as createTlsServer, Agent } from 'node:https';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import pg from 'pg';
import { parseContract } from '@open-legal-workbench/contracts';
import { TableAssistance } from '../application/table-assistance.js';
import { ModelReviewWorker } from '../application/model-review-worker.js';
import { TableAssistanceValidationWorker } from '../application/table-assistance-worker.js';
import type { PreparedTableAssistance } from '../application/table-assistanceports.js';
import { ReviewTables } from '../application/review-tables.js';
import { Tasks } from '../application/tasks.js';
import { Workbench } from '../application/workbench.js';
import { Reviews } from '../application/reviews.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Assessments } from '../application/assessments.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { TableAssistanceRepository } from '../infrastructure/postgres/table-assistance-repository.js';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import {
  planTableAssistanceDispatch,
  decodeTableAssistanceResponse,
  TableAssistanceResponsesTransport,
} from '../infrastructure/models/table-assistance.js';
import {
  parseProcessingConfiguration,
  type ConfiguredProcessor,
} from '../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import { createHttpServer } from './http.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function close(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.close((e) => (e ? reject(e) : resolve()));
    server.closeAllConnections();
  });
}
async function startApi(pool: pg.Pool, actor: string, profiles: readonly ConfiguredProcessor[]) {
  const socket = createSocketServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => socket.close((e) => (e ? reject(e) : resolve())));
  const origin = `http://127.0.0.1:${address.port}`;
  const server = createHttpServer({
    tableAssistance: new TableAssistance({
      store: new TableAssistanceRepository(pool, {
        planDispatch: planTableAssistanceDispatch,
        decodeReceipt: decodeTableAssistanceResponse,
      }),
      profiles,
      availableDispatchers: new Set(profiles.map((p) => p.id)),
    }),
    reviewTables: new ReviewTables({ store: new ReviewTableRepository(pool) }),
    tasks: new Tasks({ store: new TaskRepository(pool) }),
    workbench: new Workbench({
      store: new WorkbenchRepository(pool),
      newId: randomUUID,
      now: () => new Date(),
      sha256,
    }),
    reviews: new Reviews({ store: new ReviewRepository(pool) }),
    modelReviews: new ModelReviews({
      store: new ModelReviewRepository(pool),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    assessments: new Assessments({
      store: new AssessmentRepository(pool, {
        planDispatch: planAssessmentDispatch,
        decodeReceipt: decodeAssessmentResponse,
      }),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    extractionFidelity: new ExtractionFidelity({ store: new ExtractionFidelityRepository(pool) }),
    ingestions: new IngestionRepository(pool),
    authentication: new Authentication({
      repository: new IdentityRepository(pool),
      localDevelopmentPrincipalId: actor,
    }),
    authenticationMode: 'local-development',
    publicOrigin: origin,
    secureCookies: false,
    allowedOrigins: new Set([origin]),
  });
  server.listen(address.port, '127.0.0.1');
  await once(server, 'listening');
  let cookie = '';
  const request = (path: string, body?: unknown, authenticated = true, requestOrigin = origin) =>
    fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: requestOrigin,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(authenticated && cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
  const login = await request('/api/auth/login', {});
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  return { request, close: () => close(server) };
}
test(
  'authenticated single-cell assistance uses actual bounded HTTPS, durable receipts and exact source citations',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_cell_http_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined, app: pg.Pool | undefined;
    let created = false;
    const apis: Awaited<ReturnType<typeof startApi>>[] = [];
    const directory = await mkdtemp(join(tmpdir(), 'legal-cell-http-'));
    const key = join(directory, 'owned.key'),
      certificate = join(directory, 'owned.crt');
    const generated = spawnSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        key,
        '-out',
        certificate,
        '-days',
        '2',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost,IP:127.0.0.1',
      ],
      { stdio: 'ignore' },
    );
    assert.equal(generated.status, 0);
    let submissions = 0;
    let mode: 'valid' | 'foreign' | 'refusal' = 'valid';
    let transportFailure: unknown;
    const tls = createTlsServer(
      { key: await readFile(key), cert: await readFile(certificate) },
      (request, response) => {
        void (async () => {
          assert.equal(request.url, '/v1/responses');
          assert.equal(request.headers.authorization, 'Bearer owned-synthetic-cell-token');
          assert.equal(request.method, 'POST');
          const parts: Buffer[] = [];
          let bytes = 0;
          for await (const chunk of request) {
            const part = Buffer.from(chunk as Uint8Array);
            bytes += part.byteLength;
            assert.ok(bytes <= 131072);
            parts.push(part);
          }
          const body = JSON.parse(Buffer.concat(parts).toString('utf8')) as {
            model: string;
            store: boolean;
            tools: unknown[];
            truncation: string;
            input: { content: { text: string }[] }[];
          };
          assert.equal(body.store, false);
          assert.equal(body.truncation, 'disabled');
          assert.deepEqual(body.tools, []);
          const owned = JSON.parse(body.input[0]!.content[0]!.text) as {
            workflow: string;
            source: {
              input: { documentVersionId: string };
              segments: { id: string; text: string }[];
            };
            criterion: { answerType: string };
          };
          assert.equal(owned.workflow, 'table-cell-assistance');
          assert.equal(owned.criterion.answerType, 'boolean');
          const segment = owned.source.segments[0]!;
          assert.ok(segment.text.length > 0);
          submissions++;
          const output = {
            schemaVersion: 1,
            outcome: 'suggested',
            value: { type: 'boolean', boolean: false },
            explanation: 'Owned synthetic negative observation, requiring human inspection.',
            limitations: ['Synthetic engineering evidence only.'],
            citations: [
              {
                segmentId: mode === 'foreign' ? `seg-${'0'.repeat(64)}` : segment.id,
                quote: segment.text,
              },
            ],
          };
          response.writeHead(200, {
            'Content-Type': 'application/json',
            'x-request-id': `owned-cell-trace-${submissions}`,
          });
          response.end(
            JSON.stringify({
              object: 'response',
              id: `resp_owned_cell_${submissions}`,
              model: body.model,
              status: 'completed',
              error: null,
              incomplete_details: null,
              output: [
                {
                  type: 'message',
                  role: 'assistant',
                  status: 'completed',
                  content: [
                    mode === 'refusal'
                      ? { type: 'refusal', refusal: 'Owned synthetic refusal' }
                      : {
                          type: 'output_text',
                          text: JSON.stringify({ answer: output }),
                          annotations: [],
                        },
                  ],
                },
              ],
              usage: { input_tokens: 30, output_tokens: 10, total_tokens: 40 },
            }),
          );
        })().catch((error) => {
          transportFailure = error;
          response.destroy();
        });
      },
    );
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const tlsAddress = tls.address();
    assert.ok(tlsAddress && typeof tlsAddress !== 'string');
    const agent = new Agent({ ca: await readFile(certificate), rejectUnauthorized: true });
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 8 });
      const profile = parseProcessingConfiguration({
        schemaVersion: 1,
        profiles: [
          {
            ...syntheticProcessingConfiguration.profiles[0],
            endpoint: `https://127.0.0.1:${tlsAddress.port}/v1/responses`,
            reviewBudget: {
              currency: 'EUR',
              reservationMicros: 100000,
              maxOutstandingMicros: 1000000,
              maxConcurrentInvocations: 2,
            },
          },
        ],
      })[0]!;
      const f = await createModelReviewFixture(owner, app, profile, {
        warnings: [['Owned synthetic extraction warning: inspect source order.'], []],
      });
      const foreign = await createModelReviewFixture(owner, app, profile);
      const actor = f.principal.id,
        matter = f.matter.id;
      const tables = new ReviewTableRepository(app);
      const criteria = await tables.createCriteria(actor, matter, {
        setId: randomUUID(),
        operationId: randomUUID(),
        title: 'Owned HTTP boolean question',
        instructions: 'Inspect only the exact source row.',
        provenance: 'Owned synthetic HTTP fixture.',
        sourceDocumentIds: [],
        criteria: [
          {
            id: randomUUID(),
            question: 'Does the source state immediate termination?',
            answerType: 'boolean',
          },
        ],
      });
      assert.ok(criteria);
      const made = await tables.createTable(actor, matter, {
        tableId: randomUUID(),
        operationId: randomUUID(),
        title: 'Owned HTTP assistance table',
        criteriaSetId: criteria.criteria.set.id,
        criteriaVersion: 1,
        documentIds: f.sources.map((s) => s.documentVersionId),
      });
      assert.ok(made);
      const table = made.table.table.id,
        row = f.sources[0].documentVersionId,
        criterion = criteria.criteria.versions[0]!.criteria[0]!.id;
      const api = await startApi(app, actor, [profile]);
      apis.push(api);
      const outsider = await startApi(app, foreign.principal.id, [profile]);
      apis.push(outsider);
      const colleague = await new IdentityRepository(owner).provisionPrincipal(
        {
          id: randomUUID(),
          firmId: f.principal.firmId,
          displayName: 'Owned authorized result inspector',
        },
        'Owned table cancellation fixture',
      );
      await owner.query(
        'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
        [matter, colleague.id, f.principal.firmId],
      );
      for (const source of f.sources)
        await owner.query(
          'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
          [source.documentVersionId, matter, colleague.id, f.principal.firmId],
        );
      const reader = await startApi(app, colleague.id, [profile]);
      apis.push(reader);
      const disabled = await startApi(app, actor, []);
      apis.push(disabled);
      const cell = `/api/matters/${matter}/review-tables/${table}/rows/${row}/cells/${criterion}`;
      const runPath = (id: string) =>
        `/api/matters/${matter}/review-tables/${table}/assistance-runs/${id}`;
      const command = () => ({
        runId: randomUUID(),
        operationId: randomUUID(),
        profileId: profile.id,
        configurationSha256: profile.configurationSha256,
        expectedCellRevision: 0,
      });
      const accept = async (input: ReturnType<typeof command>) => {
        const response = await api.request(`${cell}/assistance-runs`, input);
        assert.equal(response.status, 200, await response.clone().text());
        return parseContract('table-assistance-run-response', await response.json());
      };
      const store = () =>
        new TableAssistanceRepository(app!, {
          planDispatch: planTableAssistanceDispatch,
          decodeReceipt: decodeTableAssistanceResponse,
        });
      const transport = new TableAssistanceResponsesTransport({
        profiles: [profile],
        credentialFor: () => 'owned-synthetic-cell-token',
        httpsAgent: agent,
      });
      const worker = () =>
        new ModelReviewWorker<PreparedTableAssistance>({
          store: store(),
          profiles: [profile],
          transport,
          workerId: `owned-http-dispatch-${randomUUID()}`,
        });
      const validator = () =>
        new TableAssistanceValidationWorker({
          store: store(),
          profiles: [profile],
          decodeReceipt: decodeTableAssistanceResponse,
          workerId: `owned-http-validation-${randomUUID()}`,
        });
      await t.test(
        'batch HTTP admission authenticates, rejects changed intent and recovers without current processing configuration',
        async () => {
          const madeBatchTable = await tables.createTable(actor, matter, {
            tableId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned HTTP batch admission',
            criteriaSetId: criteria.criteria.set.id,
            criteriaVersion: 1,
            documentIds: f.sources.map((source) => source.documentVersionId),
          });
          assert.ok(madeBatchTable);
          const batchTable = madeBatchTable.table.table.id;
          const path = `/api/matters/${matter}/review-tables/${batchTable}/assistance-batches`;
          const input = {
            batchId: randomUUID(),
            operationId: randomUUID(),
            profileId: profile.id,
            configurationSha256: profile.configurationSha256,
            cells: madeBatchTable.table.cells.map((selected) => ({
              rowDocumentVersionId: selected.rowDocumentVersionId,
              criterionId: selected.criterionId,
              expectedCellRevision: selected.revision,
            })),
          };
          assert.equal((await api.request(path, undefined, false)).status, 401);
          assert.equal(
            (await api.request(path, input, true, 'https://untrusted.example.invalid')).status,
            403,
          );
          assert.equal((await outsider.request(path, input)).status, 404);
          assert.equal((await api.request(path, { ...input, autoSave: true })).status, 400);
          assert.equal(
            (
              await api.request(path, {
                ...input,
                cells: [input.cells[0], { ...input.cells[0], expectedCellRevision: 1 }],
              })
            ).status,
            400,
          );
          assert.equal(
            (await api.request(path, { ...input, configurationSha256: 'b'.repeat(64) })).status,
            412,
          );
          assert.equal((await disabled.request(path, input)).status, 503);
          const response = await api.request(path, input);
          assert.equal(response.status, 200, await response.clone().text());
          const saved = parseContract('table-assistance-batch-response', await response.json());
          assert.equal(saved.replay, false);
          assert.equal(saved.batch.counts.queued, 2);
          const retry = await disabled.request(path, input);
          assert.equal(retry.status, 200, await retry.clone().text());
          const replay = parseContract('table-assistance-batch-response', await retry.json());
          assert.equal(replay.replay, true);
          assert.deepEqual(replay.batch.cells, saved.batch.cells);
          assert.equal(
            (await api.request(path, { ...input, cells: [...input.cells].reverse() })).status,
            409,
          );
          const listed = await reader.request(path);
          assert.equal(listed.status, 200);
          assert.equal(
            parseContract('table-assistance-batch-list', await listed.json()).batches[0]?.id,
            input.batchId,
          );
          assert.equal(
            (await reader.request(`${path}/${input.batchId}/cancel`, { operationId: randomUUID() }))
              .status,
            404,
          );
          assert.equal((await outsider.request(`${path}/${input.batchId}`)).status, 404);
          const cancelInput = { operationId: randomUUID() };
          const cancelled = await disabled.request(`${path}/${input.batchId}/cancel`, cancelInput);
          assert.equal(cancelled.status, 200, await cancelled.clone().text());
          const ended = parseContract('table-assistance-batch-response', await cancelled.json());
          assert.equal(ended.batch.status, 'finished');
          assert.equal(ended.batch.counts.cancelled, 2);
          const cancelledReplay = await disabled.request(
            `${path}/${input.batchId}/cancel`,
            cancelInput,
          );
          assert.equal(
            parseContract('table-assistance-batch-response', await cancelledReplay.json()).replay,
            true,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
          try {
            assert.equal((await disabled.request(path, input)).status, 404);
            assert.equal((await disabled.request(path)).status, 404);
            assert.equal((await disabled.request(`${path}/${input.batchId}`)).status, 404);
            assert.equal(
              (await disabled.request(`${path}/${input.batchId}/cancel`, cancelInput)).status,
              404,
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
              [f.sources[1].documentVersionId, actor],
            );
          }
          assert.equal(submissions, 0);
        },
      );
      await t.test(
        'authentication, CSRF, configuration CAS and disabled declaration precede durable creation',
        async () => {
          assert.equal(
            (await api.request(`${cell}/assistance-preflight`, undefined, false)).status,
            401,
          );
          assert.equal(
            (
              await api.request(
                `${cell}/assistance-runs`,
                command(),
                true,
                'https://untrusted.example.invalid',
              )
            ).status,
            403,
          );
          const response = await api.request(`${cell}/assistance-preflight`);
          assert.equal(response.status, 200);
          const preflight = parseContract('table-assistance-preflight', await response.json());
          assert.equal(preflight.profiles[0]!.processingAllowed, true);
          assert.equal(preflight.profiles[0]!.configurationSha256, profile.configurationSha256);
          assert.equal(
            (
              await api.request(`${cell}/assistance-runs`, {
                ...command(),
                configurationSha256: '0'.repeat(64),
              })
            ).status,
            412,
          );
          assert.equal(
            (
              await api.request(`${cell}/assistance-runs`, {
                ...command(),
                unspecifiedContext: 'refuse',
              })
            ).status,
            400,
          );
          assert.equal((await outsider.request(`${cell}/assistance-preflight`)).status, 404);
          const off = await disabled.request(`${cell}/assistance-preflight`);
          assert.equal(off.status, 200);
          assert.equal(
            parseContract('table-assistance-preflight', await off.json()).executionEnabled,
            false,
          );
          assert.equal((await disabled.request(`${cell}/assistance-runs`, command())).status, 503);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_runs WHERE table_id=$1',
                [table],
              )
            ).rowCount,
            0,
          );
        },
      );
      const first = command();
      await t.test('enqueue and exact retry return a single queue identity', async () => {
        assert.equal((await accept(first)).replay, false);
        assert.equal((await accept(first)).replay, true);
        assert.equal(
          (await api.request(`${cell}/assistance-runs`, { ...first, expectedCellRevision: 1 }))
            .status,
          409,
        );
        assert.equal((await outsider.request(`${cell}/assistance-runs`, first)).status, 404);
        const reconciled = await disabled.request(`${cell}/assistance-runs`, first);
        assert.equal(reconciled.status, 200);
        assert.equal(
          parseContract('table-assistance-run-response', await reconciled.json()).replay,
          true,
        );
        assert.equal(
          (await disabled.request(`${cell}/assistance-runs`, { ...first, expectedCellRevision: 1 }))
            .status,
          409,
        );
      });
      await t.test(
        'actual common dispatch captures once and a new validator resumes the durable receipt without inference',
        async () => {
          assert.equal(await worker().tick(), true);
          assert.equal(submissions, 1);
          assert.equal(transportFailure, undefined);
          assert.equal(await worker().tick(), false);
          const statusResponse = await api.request(runPath(first.runId));
          const current = parseContract(
            'table-assistance-run-response',
            await statusResponse.json(),
          );
          assert.equal(current.run.phase, 'response-recorded');
          assert.equal(await validator().tick(), true);
          assert.equal(submissions, 1);
        },
      );
      let spanId = '';
      await t.test(
        'false remains a typed suggestion with exact UTF8 citations and no human answer or generic evidence bypass',
        async () => {
          const response = await api.request(`${runPath(first.runId)}/result`);
          assert.equal(response.status, 200, await response.clone().text());
          const detail = parseContract('table-assistance-result-response', await response.json());
          assert.equal(detail.run.status, 'completed');
          assert.equal(detail.result.outcome, 'suggested');
          assert.deepEqual(detail.result.value, { type: 'boolean', boolean: false });
          assert.equal(detail.result.rowDocumentVersionId, row);
          assert.deepEqual(detail.result.warnings, [
            'Owned synthetic extraction warning: inspect source order.',
          ]);
          const span = detail.result.spans[0]!;
          spanId = span.id;
          assert.equal(span.documentVersionId, row);
          assert.equal(span.extractionVersionId, f.sources[0].extractionVersionId);
          assert.equal(span.documentContentSha256, f.sources[0].documentVersion.contentSha256);
          assert.equal(span.quote, f.sources[0].normalizedText);
          assert.equal(
            (await api.request(`/api/matters/${matter}/documents/${row}/evidence/${spanId}`))
              .status,
            404,
          );
          assert.equal((await tables.getTable(actor, matter, table))?.cells[0]?.revision, 0);
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.review_table_cell_events WHERE table_id=$1',
                [table],
              )
            ).rowCount,
            0,
          );
        },
      );
      await t.test(
        'uncited row revocation suppresses status, results, history and exact command replay',
        async () => {
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
          for (const path of [
            runPath(first.runId),
            `${runPath(first.runId)}/result`,
            `${cell}/assistance-runs`,
          ])
            assert.equal((await api.request(path)).status, 404);
          assert.equal((await api.request(`${cell}/assistance-runs`, first)).status, 404);
          assert.equal((await disabled.request(`${cell}/assistance-runs`, first)).status, 404);
          assert.equal(
            (await api.request(`/api/matters/${matter}/documents/${row}/evidence/${spanId}`))
              .status,
            404,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
        },
      );
      await t.test(
        'queued cancellation is idempotent and never invokes the HTTPS endpoint',
        async () => {
          const req = command();
          await accept(req);
          const cancel = { operationId: randomUUID() };
          assert.equal((await reader.request(runPath(req.runId))).status, 200);
          assert.equal(
            (await reader.request(`${runPath(req.runId)}/cancel`, { operationId: randomUUID() }))
              .status,
            404,
          );
          let response = await api.request(`${runPath(req.runId)}/cancel`, cancel);
          assert.equal(response.status, 200);
          assert.equal(
            parseContract('table-assistance-run-response', await response.json()).run.status,
            'cancelled',
          );
          response = await api.request(`${runPath(req.runId)}/cancel`, cancel);
          assert.equal(
            parseContract('table-assistance-run-response', await response.json()).replay,
            true,
          );
          assert.equal(await worker().tick(), false);
          assert.equal(submissions, 1);
        },
      );
      await t.test(
        'foreign citations and provider refusal become distinct terminal failures without results',
        async () => {
          for (const next of ['foreign', 'refusal'] as const) {
            mode = next;
            const req = command();
            await accept(req);
            assert.equal(await worker().tick(), true);
            assert.equal(await validator().tick(), true);
            const response = await api.request(runPath(req.runId));
            const run = parseContract('table-assistance-run-response', await response.json()).run;
            assert.equal(run.status, 'failed');
            assert.equal(
              run.errorCode,
              next === 'foreign' ? 'INVALID_EVIDENCE' : 'PROVIDER_REFUSAL',
            );
            assert.equal((await api.request(`${runPath(req.runId)}/result`)).status, 404);
          }
          assert.equal(submissions, 3);
          assert.equal(transportFailure, undefined);
        },
      );
      await t.test(
        'human save has closed authenticated input, exact result binding and idempotent ordinary evidence provenance even with execution disabled',
        async () => {
          const resultResponse = await api.request(`${runPath(first.runId)}/result`);
          const { result } = parseContract(
            'table-assistance-result-response',
            await resultResponse.json(),
          );
          const input = {
            operationId: randomUUID(),
            resultId: result.id,
            resultContentSha256: result.contentSha256,
            expectedCellRevision: result.expectedCellRevision,
            value: { type: 'boolean', boolean: false },
            rationale:
              'Owned human checked the original source and retained a negative observation.',
          };
          const path = `${runPath(first.runId)}/save`;
          assert.equal((await api.request(path, input, false)).status, 401);
          assert.equal(
            (await api.request(path, input, true, 'https://untrusted.example.invalid')).status,
            403,
          );
          assert.equal((await outsider.request(path, input)).status, 404);
          assert.equal((await api.request(path, { ...input, spanIds: [spanId] })).status, 400);
          assert.equal(
            (await api.request(path, { ...input, resultContentSha256: '0'.repeat(64) })).status,
            412,
          );
          assert.equal(
            (await api.request(path, { ...input, expectedCellRevision: 1 })).status,
            409,
          );
          const savedResponse = await disabled.request(path, input);
          assert.equal(savedResponse.status, 200, await savedResponse.clone().text());
          const saved = parseContract('table-assistance-save-mutation', await savedResponse.json());
          assert.equal(saved.replay, false);
          assert.equal(saved.provenance.resultId, result.id);
          assert.equal(saved.provenance.resultContentSha256, result.contentSha256);
          assert.equal(saved.provenance.savedBy, actor);
          assert.equal(saved.provenance.appliedCellRevision, 1);
          const savedCell = saved.table.cells.find(
            (value) => value.rowDocumentVersionId === row && value.criterionId === criterion,
          )!;
          assert.equal(savedCell.decision, null);
          assert.equal(savedCell.answer.state, 'answered');
          const replayResponse = await disabled.request(path, input);
          const replay = parseContract(
            'table-assistance-save-mutation',
            await replayResponse.json(),
          );
          assert.equal(replay.replay, true);
          assert.deepEqual(replay.receipt, saved.receipt);
          assert.deepEqual(replay.provenance, saved.provenance);
          assert.equal(
            (await disabled.request(path, { ...input, rationale: 'Changed semantic intent.' }))
              .status,
            409,
          );
          const historyResponse = await reader.request(`${cell}/assistance-saves`);
          assert.equal(historyResponse.status, 200);
          assert.deepEqual(
            parseContract('table-assistance-save-history', await historyResponse.json()).saves,
            [saved.provenance],
          );
          assert.equal(
            (await api.request(`/api/matters/${matter}/documents/${row}/evidence/${spanId}`))
              .status,
            200,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
          assert.equal((await disabled.request(path, input)).status, 404);
          assert.equal((await disabled.request(`${cell}/assistance-saves`)).status, 404);
          assert.equal(
            (await api.request(`/api/matters/${matter}/documents/${row}/evidence/${spanId}`))
              .status,
            404,
          );
          assert.equal(submissions, 3);
        },
      );
    } finally {
      for (const api of apis) await api.close();
      agent.destroy();
      await close(tls);
      await rm(directory, { recursive: true, force: true });
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
