import { MatterConversationNotes } from '../application/matter-conversation-notes.js';
import { MatterConversationNotesRepository } from '../infrastructure/postgres/matter-conversation-notes.js';
import { createSourceSpan } from '../modules/evidence/index.js';
import { createRetrievalPlan, retrievalContextSources } from '../modules/matter-assistant/index.js';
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
import {
  parseContract,
  type MatterConversationPlan,
  type CreateMatterConversationTurnInput,
} from '@open-legal-workbench/contracts';
import { MatterAssistant } from '../application/matter-assistant.js';
import { MatterConversations } from '../application/matter-conversations.js';
import { MatterConversationRepository } from '../infrastructure/postgres/matter-conversation-repository.js';
import { MatterRetrieval } from '../application/matter-retrieval.js';
import { MatterRetrievalRepository } from '../infrastructure/postgres/matter-retrieval-repository.js';
import { SourceSearchRepository } from '../infrastructure/postgres/source-search-repository.js';
import { ModelReviewWorker } from '../application/model-review-worker.js';
import { MatterAssistantValidationWorker } from '../application/matter-assistant-worker.js';
import type { PreparedMatterAssistant } from '../application/matter-assistantports.js';
import { ReviewTables } from '../application/review-tables.js';
import { Tasks } from '../application/tasks.js';
import { Workbench } from '../application/workbench.js';
import { Reviews } from '../application/reviews.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Assessments } from '../application/assessments.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import { transaction, WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { insertMatterAssistantRun } from '../infrastructure/postgres/matter-assistant-admission.js';
import {
  PdfIngestionRepository,
  stagePdfIngestionInTransaction,
} from '../infrastructure/postgres/pdf-ingestion-repository.js';
import { ownPdfIntakeRuntime } from '../application/pdf-ingestion-policy.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { MatterAssistantRepository } from '../infrastructure/postgres/matter-assistant-repository.js';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
  MatterAssistantResponsesTransport,
} from '../infrastructure/models/matter-assistant.js';
import {
  parseProcessingConfiguration,
  type ConfiguredProcessor,
} from '../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { authoredPdfIngestion } from '../test-support/pdf-ingestion.js';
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
    matterConversationNotes: new MatterConversationNotes({
      store: new MatterConversationNotesRepository(pool),
    }),
    matterConversations: new MatterConversations({
      store: new MatterConversationRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      }),
      profiles,
      availableDispatchers: new Set(profiles.map((p) => p.id)),
    }),
    matterRetrieval: new MatterRetrieval({
      plans: new MatterRetrievalRepository(pool),
      runs: new MatterAssistantRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      }),
      profiles,
      availableDispatchers: new Set(profiles.map((p) => p.id)),
    }),
    matterAssistant: new MatterAssistant({
      store: new MatterAssistantRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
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
  'matter HTTP uses bounded verified HTTPS, immutable receipts, full-source citations and explicit notes',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString }),
      databaseName = `legal_matter_http_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    const apis: Awaited<ReturnType<typeof startApi>>[] = [];
    const directory = await mkdtemp(join(tmpdir(), 'legal-matter-http-'));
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
    let mode: 'valid' | 'foreign' | 'refusal' | 'error' = 'valid';
    let transportFailure: unknown;
    const tls = createTlsServer(
      { key: await readFile(key), cert: await readFile(certificate) },
      (request, response) => {
        void (async () => {
          assert.equal(request.url, '/v1/responses');
          assert.equal(request.headers.authorization, 'Bearer owned-synthetic-matter-token');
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
            promptVersion?: string;
            transcript?: { question: string; answer: string; outcome: string }[];
            question: string;
            context: { segments: { id: string; text: string }[] };
          };
          assert.equal(owned.workflow, 'matter-assistant');
          if (owned.promptVersion === 'matter-conversation-passages-v1') {
            if (owned.question === 'What does that mean?') {
              assert.equal(owned.transcript?.length, 1);
              assert.equal(owned.transcript[0]?.question, 'What notice is stated?');
              assert.equal(
                owned.transcript[0]?.answer,
                'Owned source-bound provisional matter answer.',
              );
              assert.equal(owned.transcript[0]?.outcome, 'answered');
            } else {
              assert.equal(owned.question, 'What notice is stated?');
              assert.deepEqual(owned.transcript, []);
            }
          } else assert.equal(owned.question, 'What notice is stated?');
          const segment = owned.context.segments[0]!;
          assert.ok(segment.text.length > 0);
          submissions++;
          const output = {
            schemaVersion: 1,
            outcome: 'answered',
            answer: 'Owned source-bound provisional matter answer.',
            explanation: 'Owned synthetic negative observation, requiring human inspection.',
            limitations: ['Synthetic engineering evidence only.'],
            citations: [
              {
                segmentId: mode === 'foreign' ? `seg-${'0'.repeat(64)}` : segment.id,
                quote: segment.text,
              },
            ],
          };
          response.writeHead(mode === 'error' ? 429 : 200, {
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
      const fixtureWarnings = [
        ['Owned synthetic extraction warning: inspect source order.'],
        [],
      ] as const;
      const f = await createModelReviewFixture(owner, app, profile, { warnings: fixtureWarnings });
      const foreign = await createModelReviewFixture(owner, app, profile);
      const actor = f.principal.id,
        matter = f.matter.id;

      const api = await startApi(app, actor, [profile]),
        disabled = await startApi(app, actor, []),
        outsider = await startApi(app, foreign.principal.id, [profile]);
      apis.push(api, disabled, outsider);
      const base = `/api/matters/${matter}`,
        assistant = `${base}/assistant`,
        sources = f.sources
          .map((s) => ({
            documentVersionId: s.documentVersionId,
            documentContentSha256: s.documentVersion.contentSha256,
            extractionVersionId: s.extractionVersionId,
            extractionTextSha256: s.extractionVersion.textSha256,
          }))
          .sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId));
      const command = () => ({
        runId: randomUUID(),
        operationId: randomUUID(),
        profileId: profile.id,
        configurationSha256: profile.configurationSha256,
        question: 'What notice is stated?',
        sources,
      });
      await t.test(
        'human evidence notes use an additive authenticated v2 boundary with exact source capture',
        async () => {
          const source = f.sources[0],
            span = createSourceSpan(
              {
                documentVersion: source.documentVersion,
                extractionVersion: source.extractionVersion,
                id: randomUUID(),
                startByte: Buffer.byteLength('Synthetic contract — '),
                endByte: Buffer.byteLength('Synthetic contract — Éire 😀'),
                createdAt: new Date().toISOString(),
              },
              sha256,
            );
          await new WorkbenchRepository(app!).storeEvidence(
            actor,
            matter,
            source.documentVersionId,
            span,
          );
          const selected = { evidenceIds: [span.id] },
            input = {
              ...selected,
              noteId: randomUUID(),
              operationId: randomUUID(),
              title: 'Human source note',
              body: 'My assessment remains separate from this selected quotation.',
            };
          assert.equal(
            (await disabled.request(`${base}/notes-v2/evidence-preflight`, selected, false)).status,
            401,
          );
          assert.equal(
            (
              await disabled.request(
                `${base}/notes-v2/evidence-preflight`,
                selected,
                true,
                'https://untrusted.invalid',
              )
            ).status,
            403,
          );
          assert.equal(
            (await outsider.request(`${base}/notes-v2/evidence-preflight`, selected)).status,
            404,
          );
          const preflight = await disabled.request(`${base}/notes-v2/evidence-preflight`, selected);
          assert.equal(preflight.status, 200);
          assert.equal(preflight.headers.get('cache-control'), 'no-store');
          assert.deepEqual(
            parseContract('matter-note-evidence-preflight', await preflight.json()).evidence,
            [span],
          );
          assert.equal(
            (await disabled.request(`${base}/notes-v2`, { ...input, evidence: [span] })).status,
            400,
          );
          assert.equal(
            (
              await disabled.request(`${base}/notes-v2`, {
                ...input,
                evidenceIds: [span.id, span.id],
              })
            ).status,
            400,
          );
          const response = await disabled.request(`${base}/notes-v2`, input);
          assert.equal(response.status, 201);
          const saved = parseContract('matter-note-mutation-v2', await response.json());
          assert.equal(saved.note.versions[0]?.schemaVersion, 2);
          assert.equal(saved.note.versions[0]?.origin, null);
          assert.equal((await disabled.request(`${base}/notes/${input.noteId}`)).status, 404);
          assert.equal(
            (
              await disabled.request(
                `${base}/notes/${input.noteId}/sources/${span.documentVersionId}`,
              )
            ).status,
            404,
          );
          const edit = await disabled.request(`${base}/notes-v2/${input.noteId}/versions`, {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: 'Edited by human',
            body: 'A revised interpretation.',
          });
          assert.equal(edit.status, 200);
          assert.equal(
            parseContract('matter-note-mutation-v2', await edit.json()).receipt.appliedVersion,
            2,
          );
          const replay = await disabled.request(`${base}/notes-v2`, input);
          assert.equal(replay.status, 201);
          assert.equal(
            parseContract('matter-note-mutation-v2', await replay.json()).receipt.appliedVersion,
            1,
          );
          const exact = await disabled.request(
            `${base}/notes-v2/${input.noteId}/sources/${span.documentVersionId}`,
          );
          assert.equal(exact.status, 200);
          assert.equal(
            parseContract('matter-assistant-source-response', await exact.json()).extraction.id,
            span.extractionVersionId,
          );
          assert.equal(
            parseContract(
              'matter-note-detail-v2',
              await (await disabled.request(`${base}/notes-v2/${input.noteId}`)).json(),
            ).versions.length,
            2,
          );
        },
      );
      await t.test(
        'authenticated picker and full-source preflight preserve origin, source and configuration policy',
        async () => {
          assert.equal((await api.request(`${assistant}/inputs`, undefined, false)).status, 401);
          assert.equal(
            (await api.request(`${assistant}/inputs`, undefined, true, 'https://untrusted.invalid'))
              .status,
            403,
          );
          const inputs = await api.request(`${assistant}/inputs`);
          assert.equal(inputs.status, 200);
          assert.equal(
            parseContract('review-table-input-list', await inputs.json()).items.length,
            2,
          );
          const preflight = await api.request(`${assistant}/preflight`, { sources });
          assert.equal(preflight.status, 200);
          assert.equal(
            parseContract('matter-assistant-preflight', await preflight.json()).profiles[0]
              ?.processingAllowed,
            true,
          );
          assert.equal(
            (await api.request(`${assistant}/preflight`, { sources: [], sourceText: 'forged' }))
              .status,
            400,
          );
          const off = await disabled.request(`${assistant}/preflight`, { sources });
          assert.equal(
            parseContract('matter-assistant-preflight', await off.json()).executionEnabled,
            false,
          );
          assert.equal((await disabled.request(`${assistant}/runs`, command())).status, 503);
          assert.equal((await outsider.request(`${assistant}/inputs`)).status, 404);
        },
      );
      const store = new MatterAssistantRepository(app, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      });
      const worker = new ModelReviewWorker<PreparedMatterAssistant>({
        store,
        profiles: [profile],
        workerId: 'owned-http-matter',
        leaseMs: 60000,
        transport: new MatterAssistantResponsesTransport({
          profiles: [profile],
          httpsAgent: agent,
          credentialFor: () => 'owned-synthetic-matter-token',
        }),
      });
      const validator = new MatterAssistantValidationWorker({
        store,
        profiles: [profile],
        workerId: 'owned-http-matter-validator',
        leaseMs: 60000,
        decodeReceipt: decodeMatterAssistantResponse,
      });
      const request = command();
      await t.test(
        'request admission and worker validation return exact cited answers without creating a note',
        async () => {
          const enqueue = await api.request(`${assistant}/runs`, request);
          assert.equal(enqueue.status, 202);
          assert.equal(
            parseContract('matter-assistant-run-response', await enqueue.json()).run.status,
            'queued',
          );
          assert.equal(await worker.tick(), true);
          assert.equal(await validator.tick(), true);
          assert.equal(submissions, 1);
          assert.equal((await api.request(`${assistant}/runs`, request)).status, 202);
          assert.equal(
            (await api.request(`${assistant}/runs`, { ...request, question: 'changed' })).status,
            409,
          );
          const response = await api.request(`${assistant}/runs/${request.runId}/result`);
          assert.equal(response.status, 200);
          const value = parseContract('matter-assistant-result-response', await response.json());
          assert.equal(value.result.outcome, 'answered');
          assert.equal(value.result.spans.length, 1);
          assert.equal(value.result.sources.length, 2);
          const notes = await api.request(`${base}/notes`);
          assert.deepEqual(parseContract('matter-note-list', await notes.json()).notes, []);
        },
      );
      const result = parseContract(
        'matter-assistant-result-response',
        await (await api.request(`${assistant}/runs/${request.runId}/result`)).json(),
      ).result;
      assert.equal(result.outcome, 'answered');
      let noteId = '';
      await t.test(
        'explicit human note save, reopen and versioned edit preserve immutable source origin',
        async () => {
          const command = {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned edited legal note',
            body: 'Human edited draft after inspecting sources.',
            sources,
            origin: {
              runId: request.runId,
              resultId: result.id,
              resultContentSha256: result.contentSha256,
            },
          };
          noteId = command.noteId;
          const response = await api.request(`${base}/notes`, command);
          assert.equal(response.status, 201);
          const saved = parseContract('matter-note-mutation', await response.json());
          assert.equal(saved.note.versions[0]?.origin?.answer, result.answer);
          assert.equal(saved.note.versions[0]?.body, command.body);
          const revised = await api.request(`${base}/notes/${noteId}/versions`, {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: command.title,
            body: 'Independent human revised prose.',
          });
          assert.equal(revised.status, 200);
          assert.equal(
            parseContract('matter-note-mutation', await revised.json()).receipt.appliedVersion,
            2,
          );
          const reopened = await api.request(`${base}/notes/${noteId}`);
          assert.equal(
            parseContract('matter-note-detail', await reopened.json()).versions.length,
            2,
          );
          const source = await api.request(
            `${base}/notes/${noteId}/sources/${result.spans[0]!.documentVersionId}`,
          );
          assert.equal(
            parseContract('matter-assistant-source-response', await source.json()).sources.length,
            2,
          );
          assert.equal((await api.request(`${base}/notes`, command)).status, 201);
        },
      );
      await t.test(
        'uncited source revocation blocks every result and note disclosure including source lookup and replay',
        async () => {
          const uncited = sources.find(
            (s) => s.documentVersionId !== result.spans[0]!.documentVersionId,
          )!;
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [uncited.documentVersionId, actor],
          );
          for (const path of [
            `${assistant}/runs/${request.runId}`,
            `${assistant}/runs/${request.runId}/result`,
            `${assistant}/runs/${request.runId}/sources/${result.spans[0]!.documentVersionId}`,
            `${base}/notes/${noteId}`,
            `${base}/notes/${noteId}/sources/${result.spans[0]!.documentVersionId}`,
          ])
            assert.equal((await api.request(path)).status, 404);
          assert.equal((await api.request(`${assistant}/runs`, request)).status, 404);
          const listed = await api.request(`${base}/notes`);
          assert.deepEqual(parseContract('matter-note-list', await listed.json()).notes, []);
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [uncited.documentVersionId, actor],
          );
        },
      );
      await t.test(
        'closed output validation rejects fabricated evidence and preserves sanitized refusal',
        async () => {
          for (const next of ['foreign', 'refusal', 'error'] as const) {
            mode = next;
            const request = command();
            assert.equal((await api.request(`${assistant}/runs`, request)).status, 202);
            assert.equal(await worker.tick(), true);
            assert.equal(await validator.tick(), true);
            const response = await api.request(`${assistant}/runs/${request.runId}`),
              run = parseContract('matter-assistant-run-response', await response.json()).run;
            assert.equal(run.status, 'failed');
            assert.equal(
              run.errorCode,
              next === 'foreign'
                ? 'INVALID_EVIDENCE'
                : next === 'refusal'
                  ? 'PROVIDER_REFUSAL'
                  : 'PROVIDER_ERROR',
            );
            assert.equal(
              (await api.request(`${assistant}/runs/${request.runId}/result`)).status,
              404,
            );
          }
          assert.equal(submissions, 4);
          assert.equal(transportFailure, undefined);
        },
      );
      await t.test(
        'manual note create and reopen remain available without execution configuration',
        async () => {
          const response = await disabled.request(`${base}/notes`, {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Manual notes',
            body: 'No processor needed.',
            sources: [],
            origin: null,
          });
          assert.equal(response.status, 201);
          assert.equal(
            parseContract('matter-note-mutation', await response.json()).note.versions[0]?.origin,
            null,
          );
        },
      );
      await t.test(
        'retrieved questions have a separate authenticated exact-plan HTTP boundary and real verified HTTPS execution',
        async () => {
          mode = 'valid';
          const search = new SourceSearchRepository(app!),
            retrieval = `${assistant}/retrieval`;
          while (await search.rebuildNext()) {
            /* isolated owned fixtures only */
          }
          const planCommand = {
            planId: randomUUID(),
            operationId: randomUUID(),
            question: 'What notice is stated?',
          };
          assert.equal((await api.request(`${retrieval}/plans`, planCommand, false)).status, 401);
          assert.equal(
            (
              await api.request(
                `${retrieval}/plans`,
                planCommand,
                true,
                'https://untrusted.invalid',
              )
            ).status,
            403,
          );
          assert.equal(
            (await api.request(`${retrieval}/plans`, { ...planCommand, sourceText: 'forged' }))
              .status,
            400,
          );
          const planned = await api.request(`${retrieval}/plans`, planCommand);
          assert.equal(planned.status, 200);
          const { plan } = parseContract('matter-retrieval-plan-response', await planned.json());
          assert.equal(plan.outcome, 'ready');
          assert.equal((await outsider.request(`${retrieval}/plans/${plan.id}`)).status, 404);
          assert.equal(
            (await api.request(`${retrieval}/plans/${plan.id}?question=forbidden`)).status,
            400,
          );
          const replay = await api.request(`${retrieval}/plans`, planCommand);
          assert.equal(
            parseContract('matter-retrieval-plan-response', await replay.json()).replay,
            true,
          );
          const off = await disabled.request(`${retrieval}/plans/${plan.id}/preflight`, {});
          assert.equal(
            parseContract('matter-retrieval-preflight', await off.json()).preflight
              .executionEnabled,
            false,
          );
          const preflight = await api.request(`${retrieval}/plans/${plan.id}/preflight`, {});
          assert.equal(
            parseContract('matter-retrieval-preflight', await preflight.json()).preflight
              .profiles[0]!.processingAllowed,
            true,
          );
          const request = {
            runId: randomUUID(),
            operationId: randomUUID(),
            planId: plan.id,
            planSha256: plan.planSha256,
            profileId: profile.id,
            configurationSha256: profile.configurationSha256,
          };
          assert.equal(
            (await api.request(`${retrieval}/runs`, { ...request, planSha256: 'f'.repeat(64) }))
              .status,
            409,
          );
          assert.equal((await api.request(`${retrieval}/runs`, request)).status, 202);
          assert.equal((await api.request(`${retrieval}/runs`, request)).status, 202);
          assert.equal(await worker.tick(), true);
          assert.equal(await validator.tick(), true);
          const done = await api.request(`${retrieval}/runs/${request.runId}/result`);
          assert.equal(done.status, 200);
          const response = parseContract('matter-retrieval-result-response', await done.json());
          assert.equal(response.run.phase, 'validated');
          assert.equal(response.plan.planSha256, plan.planSha256);
          assert.equal(response.result.spans.length, 1);
          const source = await api.request(
            `${retrieval}/runs/${request.runId}/sources/${response.result.spans[0]!.documentVersionId}`,
          );
          assert.equal(
            parseContract('matter-retrieval-source-response', await source.json()).planSha256,
            plan.planSha256,
          );
          const listed = parseContract(
            'matter-retrieval-run-list',
            await (await api.request(`${retrieval}/runs`)).json(),
          );
          assert.equal(listed.items[0]!.run.id, request.runId);
          assert.equal(listed.items[0]!.plan.scopeCount, plan.scope.length);
          assert.equal(Object.hasOwn(listed.items[0]!.plan, 'scope'), false);
          for (const suffix of [
            '',
            '/result',
            `/sources/${response.result.spans[0]!.documentVersionId}`,
          ])
            assert.equal(
              (await api.request(`${assistant}/runs/${request.runId}${suffix}`)).status,
              404,
            );
          assert.equal(
            (
              await api.request(`${base}/notes`, {
                noteId: randomUUID(),
                operationId: randomUUID(),
                title: 'Cannot weaken retrieved scope',
                body: 'Owned prose',
                sources: response.result.sources,
                origin: {
                  runId: request.runId,
                  resultId: response.result.id,
                  resultContentSha256: response.result.contentSha256,
                },
              })
            ).status,
            404,
          );
          const noHits = parseContract(
            'matter-retrieval-plan-response',
            await (
              await api.request(`${retrieval}/plans`, {
                planId: randomUUID(),
                operationId: randomUUID(),
                question: 'zephyrmissing',
              })
            ).json(),
          ).plan;
          assert.equal(noHits.outcome, 'no-matches');
          assert.equal(
            (
              await api.request(`${retrieval}/runs`, {
                ...request,
                runId: randomUUID(),
                operationId: randomUUID(),
                planId: noHits.id,
                planSha256: noHits.planSha256,
              })
            ).status,
            409,
          );
          const cancelledInput = { ...request, runId: randomUUID(), operationId: randomUUID() };
          assert.equal((await api.request(`${retrieval}/runs`, cancelledInput)).status, 202);
          const cancellation = await api.request(
            `${retrieval}/runs/${cancelledInput.runId}/cancel`,
            { operationId: randomUUID() },
          );
          assert.equal(
            parseContract('matter-retrieval-run-response', await cancellation.json()).run.status,
            'cancelled',
          );
          assert.equal(await worker.tick(), false);
          assert.equal(submissions, 5);
          assert.equal(transportFailure, undefined);
        },
      );
      await t.test(
        'two real conversation turns retain canonical evidence through verified HTTPS and independent validation',
        async () => {
          mode = 'valid';
          const before = submissions;
          const input = {
            conversationId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned HTTPS conversation',
          };
          const path = `${assistant}/conversations`;
          assert.equal((await api.request(path, input)).status, 200);
          const thread = `${path}/${input.conversationId}`;
          let head: string | null = null;
          let firstSpan:
            | {
                documentVersionId: string;
                extractionVersionId: string;
                startByte: number;
                endByte: number;
                quote: string;
              }
            | undefined;
          for (const [index, question] of [
            'What notice is stated?',
            'What does that mean?',
          ].entries()) {
            const preview: MatterConversationPlan = parseContract(
              'matter-conversation-plan-response',
              await (
                await api.request(`${thread}/plans`, {
                  planId: randomUUID(),
                  operationId: randomUUID(),
                  expectedRevision: index,
                  expectedHeadTurnId: head,
                  question,
                })
              ).json(),
            ).plan;
            assert.equal(preview.outcome, 'ready');
            if (index === 1) {
              assert.equal(preview.retrieval.outcome, 'no-matches');
              assert.equal(
                preview.history[0]?.result?.answer,
                'Owned source-bound provisional matter answer.',
              );
            }
            const command: CreateMatterConversationTurnInput = {
              turnId: randomUUID(),
              runId: randomUUID(),
              operationId: randomUUID(),
              expectedRevision: index,
              expectedHeadTurnId: head,
              planId: preview.id,
              planSha256: preview.planSha256,
              profileId: profile.id,
              configurationSha256: profile.configurationSha256,
            };
            assert.equal((await api.request(`${thread}/turns`, command)).status, 202);
            assert.equal(await worker.tick(), true);
            assert.equal(await validator.tick(), true);
            const response = await api.request(`${thread}/turns/${command.turnId}/result`);
            assert.equal(response.status, 200);
            const value = parseContract(
              'matter-conversation-result-response',
              await response.json(),
            );
            assert.equal(value.result.outcome, 'answered');
            const span = value.result.spans[0]!;
            if (!firstSpan) firstSpan = span;
            else
              for (const field of [
                'documentVersionId',
                'extractionVersionId',
                'startByte',
                'endByte',
                'quote',
              ] as const)
                assert.equal(span[field], firstSpan[field]);
            const source = parseContract(
              'matter-conversation-source-envelope',
              await (
                await api.request(
                  `${thread}/turns/${command.turnId}/sources/${span.documentVersionId}`,
                )
              ).json(),
            ).source;
            assert.equal(source.extraction.id, span.extractionVersionId);
            assert.equal(
              Buffer.from(source.extraction.normalizedText)
                .subarray(span.startByte, span.endByte)
                .toString('utf8'),
              span.quote,
            );
            head = command.turnId;
          }
          assert.equal(
            parseContract('matter-conversation-detail', await (await api.request(thread)).json())
              .turns.length,
            2,
          );
          assert.equal(submissions - before, 2);
          assert.equal(transportFailure, undefined);
        },
      );
      await t.test(
        'legacy Assistant checks exact selected and frozen formats before dispatch',
        async (t) => {
          assert.ok(app && owner);
          const before = submissions;
          const retrieval = `${assistant}/retrieval`;
          const planInput = {
            planId: randomUUID(),
            operationId: randomUUID(),
            question: 'What notice is stated?',
          };
          const frozenResponse = await api.request(`${retrieval}/plans`, planInput);
          assert.equal(frozenResponse.status, 200);
          const { plan } = parseContract(
            'matter-retrieval-plan-response',
            await frozenResponse.json(),
          );
          assert.equal(plan.outcome, 'ready');
          const pdf = authoredPdfIngestion([
            'Owned synthetic PDF body outside the legacy profile.',
          ]);
          await transaction(app, (client) =>
            stagePdfIngestionInTransaction(client, actor, matter, pdf.staging),
          );
          const runtime = ownPdfIntakeRuntime({
            configurationSha256: pdf.result.configurationSha256,
            isAvailable: () => true,
            withdraw: () => {},
            quarantine: () => {},
            extract: () => Promise.reject(new Error('Authored storage-state fixture')),
          });
          const intake = new PdfIngestionRepository(app, runtime);
          const selected = { ...command(), sources: [sources[0]!] };
          assert.equal(
            (await api.request(`${assistant}/preflight`, { sources: selected.sources })).status,
            200,
          );
          assert.equal((await api.request(`${assistant}/runs`, selected)).status, 202);

          const lease = await intake.claim('owned-legacy-assistant', 20_000);
          assert.ok(lease);
          await intake.complete(lease, {
            intakeProfile: 'native-pdf-intake-v1',
            extraction: pdf.result,
          });
          const picker = await api.request(`${assistant}/inputs`);
          assert.equal(picker.status, 200);
          const choices = parseContract('review-table-input-list', await picker.json());
          assert.equal(choices.hasMore, false);
          assert.deepEqual(
            choices.items
              .map((item) => item.input)
              .sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId)),
            sources,
          );
          const pdfRef = {
            documentVersionId: pdf.staging.documentVersionId,
            extractionVersionId: pdf.staging.extractionVersionId,
            documentContentSha256: pdf.result.inputSha256,
            extractionTextSha256: pdf.result.textSha256,
          };
          await t.test(
            'legacy note mutations refuse exact authorized PDF sources and conceal inaccessible evidence',
            async () => {
              const store = new WorkbenchRepository(app!);
              const document = await store.getDocument(actor, matter, pdfRef.documentVersionId);
              assert.ok(document);
              const span = createSourceSpan(
                {
                  documentVersion: document.documentVersion,
                  extractionVersion: document.extractionVersion,
                  id: randomUUID(),
                  startByte: 0,
                  endByte: Buffer.byteLength('Owned synthetic PDF'),
                  createdAt: new Date().toISOString(),
                },
                sha256,
              );
              await store.storeEvidence(actor, matter, pdfRef.documentVersionId, span);
              const note = {
                noteId: randomUUID(),
                operationId: randomUUID(),
                title: 'Owned unsupported note',
                body: 'Owned note prose.',
              };
              const evidence = {
                ...note,
                noteId: randomUUID(),
                operationId: randomUUID(),
                evidenceIds: [span.id],
              };
              for (const [path, payload] of [
                [`${base}/notes`, { ...note, sources: [pdfRef], origin: null }],
                [`${base}/notes-v2/evidence-preflight`, { evidenceIds: evidence.evidenceIds }],
                [`${base}/notes-v2`, evidence],
              ] as const) {
                const response = await disabled.request(path, payload);
                assert.equal(response.status, 409);
                assert.deepEqual(await response.json(), {
                  error: {
                    code: 'SOURCE_PROFILE_UNSUPPORTED',
                    message:
                      'Saved notes in this view support DOCX and TXT sources. Review your selection.',
                  },
                });
                assert.equal((await outsider.request(path, payload)).status, 404);
              }
              assert.equal(
                (
                  await owner!.query(
                    'SELECT 1 FROM workbench.matter_note_operations WHERE operation_id=ANY($1::uuid[])',
                    [[note.operationId, evidence.operationId]],
                  )
                ).rowCount,
                0,
              );
              for (const id of [note.noteId, evidence.noteId])
                assert.equal((await disabled.request(`${base}/notes-v3/${id}`)).status, 404);
              const manual = {
                ...note,
                noteId: randomUUID(),
                operationId: randomUUID(),
                sources: [],
                origin: null,
              };
              assert.equal((await disabled.request(`${base}/notes`, manual)).status, 201);
              const replay = await disabled.request(`${base}/notes`, manual);
              assert.equal(replay.status, 201);
              assert.equal(parseContract('matter-note-mutation', await replay.json()).replay, true);
            },
          );
          const unsupported = { ...command(), sources: [pdfRef] };
          for (const [path, input] of [
            [`${assistant}/preflight`, { sources: unsupported.sources }],
            [`${assistant}/runs`, unsupported],
          ] as const) {
            const response = await api.request(path, input);
            assert.equal(response.status, 409);
            assert.deepEqual(await response.json(), {
              error: {
                code: 'SOURCE_PROFILE_UNSUPPORTED',
                message:
                  'Selected-source questions support DOCX and TXT documents. Review your selection.',
              },
            });
          }
          assert.equal(
            (
              await api.request(`${assistant}/preflight`, {
                sources: [
                  pdfRef,
                  { ...sources[0]!, documentVersionId: foreign.sources[0].documentVersionId },
                ],
              })
            ).status,
            404,
          );
          assert.equal(
            (
              await api.request(`${assistant}/preflight`, {
                sources: [{ ...pdfRef, extractionTextSha256: 'f'.repeat(64) }],
              })
            ).status,
            422,
          );
          assert.equal((await api.request(`${assistant}/runs/${unsupported.runId}`)).status, 404);
          const rejected = await owner.query(
            'SELECT 1 FROM workbench.matter_assistant_operations WHERE operation_id=$1',
            [unsupported.operationId],
          );
          assert.equal(rejected.rowCount, 0);
          assert.equal(
            (await api.request(`${assistant}/preflight`, { sources: selected.sources })).status,
            200,
          );
          const replay = await api.request(`${assistant}/runs`, selected);
          assert.equal(replay.status, 202);
          assert.equal(
            parseContract('matter-assistant-run-response', await replay.json()).replay,
            true,
          );
          assert.equal(
            (
              await api.request(`${assistant}/runs/${selected.runId}/cancel`, {
                operationId: randomUUID(),
              })
            ).status,
            200,
          );

          const oldPlan = await api.request(`${retrieval}/plans`, planInput);
          assert.equal(oldPlan.status, 200);
          assert.deepEqual(parseContract('matter-retrieval-plan-response', await oldPlan.json()), {
            plan,
            replay: true,
          });
          assert.equal(
            (await api.request(`${retrieval}/plans/${plan.id}/preflight`, {})).status,
            200,
          );

          // Import a structurally valid historical run with a PDF outside its selected passages.
          // Give it every processing grant so a missing format barrier would permit claim.
          const { revision } = await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: matter,
              documentVersionId: pdfRef.documentVersionId,
              profileId: profile.id,
              configurationSha256: profile.configurationSha256,
              active: true,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned frozen legacy profile fixture',
          );
          const { planSha256: oldDigest, ...frozen } = plan;
          void oldDigest;
          const forged = createRetrievalPlan(
            {
              ...frozen,
              id: randomUUID(),
              scope: [...plan.scope, pdfRef].sort((a, b) =>
                a.documentVersionId.localeCompare(b.documentVersionId),
              ),
              coverage: {
                ...plan.coverage,
                total: plan.coverage.total + 1,
                ready: plan.coverage.ready + 1,
              },
            },
            sha256,
          );
          const runId = randomUUID();
          const prepared = planMatterAssistantDispatch({
            runId,
            firmId: f.principal.firmId,
            matterId: matter,
            principalId: actor,
            question: forged.question,
            refs: retrievalContextSources(forged),
            policyRevision: revision,
            profile,
            sources: retrievalContextSources(forged).map((ref) => {
              const index = f.sources.findIndex(
                (source) => source.documentVersionId === ref.documentVersionId,
              );
              const input = f.sources[index]!;
              return {
                document: input.documentVersion,
                extraction: input.extractionVersion,
                warnings: fixtureWarnings[index]!,
              };
            }),
            retrieval: forged,
          });
          await transaction(owner, async (client) => {
            await client.query(
              'INSERT INTO workbench.matter_retrieval_plans(id,firm_id,matter_id,subject_id,operation_id,request_sha256,plan_sha256,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
              [
                forged.id,
                f.principal.firmId,
                matter,
                actor,
                randomUUID(),
                'a'.repeat(64),
                forged.planSha256,
                forged,
              ],
            );
            await insertMatterAssistantRun(client, {
              actor,
              matter,
              operationId: randomUUID(),
              requestSha256: 'b'.repeat(64),
              profile,
              prepared,
            });
          });
          assert.equal(
            (await api.request(`${retrieval}/plans/${forged.id}/preflight`, {})).status,
            404,
          );
          assert.equal((await api.request(`${retrieval}/runs/${runId}`)).status, 404);
          const history = await api.request(`${retrieval}/runs`);
          assert.equal(history.status, 200);
          assert.ok(
            parseContract('matter-retrieval-run-list', await history.json()).items.every(
              (item) => item.run.id !== runId,
            ),
          );
          assert.equal(await worker.tick(), false);
          assert.equal(submissions, before);
          assert.equal(
            (
              await owner.query<{ error_code: string }>(
                'SELECT error_code FROM workbench.matter_assistant_runs WHERE id=$1',
                [runId],
              )
            ).rows[0]?.error_code,
            'ACCESS_REVOKED',
          );
        },
      );
    } finally {
      for (const api of apis) await api.close();
      agent.destroy();
      await close(tls);
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
      await rm(directory, { recursive: true, force: true });
    }
  },
);

test(
  'conversation HTTP retains exact two-turn context and creator-only all-source authority',
  { timeout: 90000 },
  async () => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_conversation_http_${randomUUID().replaceAll('-', '')}`;
    const address = new URL(connectionString);
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    const apis: Awaited<ReturnType<typeof startApi>>[] = [];
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 8 });
      const f = await createModelReviewFixture(owner, app);
      const foreign = await createModelReviewFixture(owner, app);
      const peer = await new IdentityRepository(owner).provisionPrincipal(
        {
          id: randomUUID(),
          firmId: f.principal.firmId,
          displayName: 'Owned readable colleague',
        },
        'Owned conversation HTTP fixture',
      );
      await owner.query(
        'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
        [f.matter.id, peer.id, peer.firmId],
      );
      for (const source of f.sources)
        await owner.query(
          'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
          [source.documentVersionId, f.matter.id, peer.id, peer.firmId],
        );
      const api = await startApi(app, f.principal.id, [f.profile]);
      const colleague = await startApi(app, peer.id, [f.profile]);
      const outsider = await startApi(app, foreign.principal.id, [f.profile]);
      apis.push(api, colleague, outsider);
      const search = new SourceSearchRepository(app);
      while (await search.rebuildNext()) {
        /* owned isolated projections */
      }
      const base = `/api/matters/${f.matter.id}/assistant/conversations`;
      const input = {
        conversationId: randomUUID(),
        operationId: randomUUID(),
        title: 'Notice questions',
      };
      assert.equal((await api.request(base, input, false)).status, 401);
      assert.equal((await api.request(base, input, true, 'https://untrusted.invalid')).status, 403);
      assert.equal((await api.request(base, { ...input, history: [] })).status, 400);
      assert.equal((await outsider.request(base, input)).status, 404);
      const made = await api.request(base, input);
      assert.equal(made.status, 200);
      assert.equal(made.headers.get('cache-control'), 'no-store');
      assert.equal(parseContract('matter-conversation-response', await made.json()).replay, false);
      assert.equal(
        parseContract('matter-conversation-response', await (await api.request(base, input)).json())
          .replay,
        true,
      );
      assert.equal((await api.request(base, { ...input, title: 'Changed intent' })).status, 409);
      const thread = `${base}/${input.conversationId}`;
      assert.equal((await colleague.request(thread)).status, 404);
      assert.equal(
        parseContract('matter-conversation-list', await (await colleague.request(base)).json())
          .conversations.length,
        0,
      );
      assert.equal((await api.request(`${thread}?question=not-in-url`)).status, 400);
      const store = new MatterAssistantRepository(app, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      });
      const advance = async (
        number: number,
        expectedHeadTurnId: string | null,
        question: string,
      ) => {
        const previewCommand = {
          planId: randomUUID(),
          operationId: randomUUID(),
          expectedRevision: number - 1,
          expectedHeadTurnId,
          question,
        };
        const previewResponse = await api.request(`${thread}/plans`, previewCommand);
        assert.equal(previewResponse.status, 200);
        const preview = parseContract(
          'matter-conversation-plan-response',
          await previewResponse.json(),
        );
        assert.equal(preview.plan.outcome, 'ready');
        assert.equal(preview.plan.history.length, number - 1);
        assert.equal((await colleague.request(`${thread}/plans/${preview.plan.id}`)).status, 404);
        assert.equal(
          (
            await api.request(
              `/api/matters/${f.matter.id}/assistant/retrieval/plans/${preview.plan.id}`,
            )
          ).status,
          404,
        );
        const preflight = await api.request(`${thread}/plans/${preview.plan.id}/preflight`);
        assert.equal(preflight.status, 200);
        assert.equal(
          parseContract('matter-conversation-preflight', await preflight.json()).preflight
            .profiles[0]?.processingAllowed,
          true,
        );
        assert.equal(
          parseContract(
            'matter-conversation-plan-response',
            await (await api.request(`${thread}/plans`, previewCommand)).json(),
          ).replay,
          true,
        );
        const turnCommand = {
          turnId: randomUUID(),
          runId: randomUUID(),
          operationId: randomUUID(),
          expectedRevision: number - 1,
          expectedHeadTurnId,
          planId: preview.plan.id,
          planSha256: preview.plan.planSha256,
          profileId: f.profile.id,
          configurationSha256: f.profile.configurationSha256,
        };
        assert.equal(
          (await api.request(`${thread}/turns`, { ...turnCommand, planSha256: 'f'.repeat(64) }))
            .status,
          409,
        );
        const admitted = await api.request(`${thread}/turns`, turnCommand);
        assert.equal(admitted.status, 202);
        assert.equal(
          parseContract('matter-conversation-turn-response', await admitted.json()).run.status,
          'queued',
        );
        assert.equal(
          parseContract(
            'matter-conversation-turn-response',
            await (await api.request(`${thread}/turns`, turnCommand)).json(),
          ).replay,
          true,
        );
        const lease = await store.claim('owned-conversation-http', 60000, [f.profile]);
        assert.ok(lease);
        assert.equal(lease.runId, turnCommand.runId);
        const prepared = await store.prepareDispatch(lease, f.profile);
        assert.ok(prepared);
        assert.equal(prepared.manifest.schemaVersion, 3);
        if (number === 2) {
          assert.equal(preview.plan.retrieval.outcome, 'no-matches');
          assert.ok(prepared.body.includes('What notice is stated?'));
          assert.ok(prepared.body.includes('Owned synthetic answer'));
        }
        const wire = JSON.parse(prepared.body) as { input: { content: { text: string }[] }[] };
        const payload = JSON.parse(wire.input[0]!.content[0]!.text) as {
          context: { segments: { id: string; text: string }[] };
        };
        const segment = payload.context.segments[0]!;
        // Explicit synthetic receipt injection proves HTTP/journal mechanics; real HTTPS is covered separately.
        const output = {
          answer: {
            schemaVersion: 1,
            outcome: 'answered',
            answer: 'Owned synthetic answer',
            explanation: 'Inspect the retained literal passage.',
            limitations: ['Synthetic mechanical proof only.'],
            citations: [{ segmentId: segment.id, quote: segment.text }],
          },
        };
        assert.equal(
          await store.storeReceipt(lease, {
            bytes: Buffer.from(
              JSON.stringify({
                object: 'response',
                id: 'owned-http-conversation-response',
                model: f.profile.model,
                status: 'completed',
                error: null,
                incomplete_details: null,
                output: [
                  {
                    type: 'message',
                    role: 'assistant',
                    status: 'completed',
                    content: [
                      { type: 'output_text', text: JSON.stringify(output), annotations: [] },
                    ],
                  },
                ],
                usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
              }),
            ),
            httpStatus: 200,
            providerRequestId: 'owned-http-conversation-request',
            usage: { inputTokens: 10, outputTokens: 20 },
          }),
          true,
        );
        assert.equal(await store.parkResponse(lease), true);
        const validationLease = await store.claimValidation(
          'owned-conversation-http-validation',
          60000,
          [f.profile],
        );
        assert.ok(validationLease);
        const validation = await store.loadValidation(validationLease, f.profile);
        assert.ok(validation);
        assert.ok(
          await store.publish(
            validationLease,
            f.profile,
            decodeMatterAssistantResponse(validation),
          ),
        );
        const resultResponse = await api.request(`${thread}/turns/${turnCommand.turnId}/result`);
        assert.equal(resultResponse.status, 200);
        const result = parseContract(
          'matter-conversation-result-response',
          await resultResponse.json(),
        );
        assert.equal(result.result.outcome, 'answered');
        const span = result.result.spans[0]!;
        assert.equal(
          (
            await colleague.request(
              `${thread}/turns/${turnCommand.turnId}/sources/${span.documentVersionId}`,
            )
          ).status,
          404,
        );
        const exact = await api.request(
          `${thread}/turns/${turnCommand.turnId}/sources/${span.documentVersionId}`,
        );
        assert.equal(exact.status, 200);
        const source = parseContract(
          'matter-conversation-source-envelope',
          await exact.json(),
        ).source;
        assert.equal(source.extraction.id, span.extractionVersionId);
        assert.equal(
          Buffer.from(source.extraction.normalizedText)
            .subarray(span.startByte, span.endByte)
            .toString('utf8'),
          span.quote,
        );
        assert.equal(
          (await api.request(`/api/matters/${f.matter.id}/assistant/runs/${turnCommand.runId}`))
            .status,
          404,
        );
        assert.equal(
          (
            await api.request(
              `/api/matters/${f.matter.id}/assistant/retrieval/runs/${turnCommand.runId}`,
            )
          ).status,
          404,
        );
        return { turnCommand, result: result.result, preview };
      };
      const first = await advance(1, null, 'What notice is stated?');
      const second = await advance(2, first.turnCommand.turnId, 'What does that mean?');
      assert.equal(
        (
          await api.request(`${thread}/plans`, {
            planId: randomUUID(),
            operationId: randomUUID(),
            expectedRevision: 1,
            expectedHeadTurnId: first.turnCommand.turnId,
            question: 'Stale tab',
          })
        ).status,
        409,
      );
      const detail = parseContract(
        'matter-conversation-detail',
        await (await api.request(thread)).json(),
      );
      assert.equal(detail.conversation.revision, 2);
      assert.equal(detail.conversation.headTurnId, second.turnCommand.turnId);
      assert.equal(detail.turns.length, 2);
      assert.equal(
        (
          await api.request(`/api/matters/${f.matter.id}/notes`, {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Cannot weaken conversation authority',
            body: 'Owned note',
            sources: second.result.sources,
            origin: {
              runId: second.turnCommand.runId,
              resultId: second.result.id,
              resultContentSha256: second.result.contentSha256,
            },
          })
        ).status,
        404,
      );
      const cited = new Set(
        [...first.result.spans, ...second.result.spans].map((span) => span.documentVersionId),
      );
      const uncited = f.sources.find((source) => !cited.has(source.documentVersionId));
      assert.ok(uncited, 'One considered source remains uncited by the owned receipts');
      await owner.query(
        'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
        [f.principal.id, uncited.documentVersionId],
      );
      for (const path of [
        thread,
        `${thread}/plans/${first.preview.plan.id}`,
        `${thread}/turns/${second.turnCommand.turnId}`,
        `${thread}/turns/${second.turnCommand.turnId}/result`,
        `${thread}/turns/${second.turnCommand.turnId}/sources/${second.result.spans[0]!.documentVersionId}`,
      ])
        assert.equal((await api.request(path)).status, 404);
      assert.equal(
        parseContract('matter-conversation-list', await (await api.request(base)).json())
          .conversations.length,
        0,
      );
      assert.equal((await api.request(`${thread}/turns`, second.turnCommand)).status, 404);
    } finally {
      for (const api of apis) await api.close();
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
