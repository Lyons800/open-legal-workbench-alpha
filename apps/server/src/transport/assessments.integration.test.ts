import { ReviewTables } from '../application/review-tables.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { Tasks } from '../application/tasks.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { createServer as createTlsServer } from 'node:https';
import { createServer as createReservationServer, type Server } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { Pool } from 'pg';
import { parseContract } from '@open-legal-workbench/contracts';
import { Assessments } from '../application/assessments.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Reviews } from '../application/reviews.js';
import { Workbench } from '../application/workbench.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import {
  parseProcessingConfiguration,
  type ConfiguredProcessor,
} from '../processing-configuration.js';
import { createHttpServer } from './http.js';

type Fixture = Awaited<ReturnType<typeof createModelReviewFixture>>;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function close(server: Server) {
  await new Promise<void>((accept, reject) => {
    server.close((error) => (error ? reject(error) : accept()));
    server.closeAllConnections();
  });
}
async function startApi(pool: Pool, f: Fixture, enabled = true, cookie = '') {
  const reservation = createReservationServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  await close(reservation);
  const origin = `http://127.0.0.1:${address.port}`;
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
      profiles: [],
      availableDispatchers: new Set(),
    }),
    assessments: new Assessments({
      store: new AssessmentRepository(pool, {
        planDispatch: planAssessmentDispatch,
        decodeReceipt: decodeAssessmentResponse,
      }),
      profiles: enabled ? [f.profile] : [],
      availableDispatchers: new Set(enabled ? [f.profile.id] : []),
    }),
    ingestions: new IngestionRepository(pool),
    authentication: new Authentication({
      repository: new IdentityRepository(pool),
      localDevelopmentPrincipalId: f.principal.id,
    }),
    authenticationMode: 'local-development',
    publicOrigin: origin,
    secureCookies: false,
    allowedOrigins: new Set([origin]),
  });
  server.listen(address.port, '127.0.0.1');
  await once(server, 'listening');
  const request = (
    path: string,
    body?: unknown,
    authenticated = true,
    extraHeaders: Record<string, string> = {},
  ) =>
    fetch(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: origin,
        ...(cookie && authenticated ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...extraHeaders,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
  if (!cookie) {
    const response = await request('/api/auth/login', {});
    assert.equal(response.status, 200);
    cookie = response.headers.get('set-cookie')!.split(';')[0]!;
  }
  return { request, cookie, close: () => close(server) };
}

async function worker(
  connectionString: string,
  profile: ConfiguredProcessor,
  directory: string,
  certificatePath: string,
) {
  const { configurationSha256: _hash, ...descriptor } = profile;
  void _hash;
  const config = join(directory, `catalog-${randomUUID()}.json`);
  await writeFile(config, JSON.stringify({ schemaVersion: 1, profiles: [descriptor] }), {
    mode: 0o600,
  });
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL('../model-worker.js', import.meta.url)), '--once'],
    {
      env: {
        PATH: process.env.PATH ?? '/usr/bin:/bin',
        LEGAL_DATABASE_URL: connectionString,
        LEGAL_ASSESSMENT_WORKER_MODE: '1',
        LEGAL_PROCESSOR_CONFIG_FILE: config,
        [profile.credentialEnvironmentVariable]: 'owned-synthetic-token',
        NODE_EXTRA_CA_CERTS: certificatePath,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let output = '';
  child.stdout.on('data', (part: Buffer) => {
    output += part.toString('utf8');
  });
  child.stderr.on('data', (part: Buffer) => {
    output += part.toString('utf8');
  });
  const timeout = setTimeout(() => child.kill('SIGKILL'), 15000);
  try {
    const [code, signal] = (await once(child, 'close')) as [number | null, NodeJS.Signals | null];
    assert.equal(signal, null, 'A bounded assessment worker cycle must exit normally');
    assert.equal(code, 0, 'The actual assessment executable must complete its owned cycle');
    assert.ok(!output.includes('owned-synthetic-token'));
    assert.ok(!output.includes('postgres'));
  } finally {
    clearTimeout(timeout);
    await rm(config, { force: true });
  }
}

test(
  'versioned assessment HTTP, verified TLS and real optional worker executable publish and promote exact evidence',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new Pool({ connectionString });
    const databaseName = `legal_assessment_http_${randomUUID().replaceAll('-', '')}`;
    let owner: Pool | undefined;
    let application: Pool | undefined;
    let created = false;
    let api: Awaited<ReturnType<typeof startApi>> | undefined;
    const directory = await mkdtemp(join(tmpdir(), 'legal-assessment-http-'));
    const keyPath = join(directory, 'owned.key');
    const certificatePath = join(directory, 'owned.crt');
    const generated = spawnSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certificatePath,
        '-days',
        '2',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost,IP:127.0.0.1',
      ],
      { stdio: 'ignore' },
    );
    assert.equal(generated.status, 0, 'Generate an owned ephemeral TLS certificate');
    let submissions = 0;
    let mode: 'valid' | 'foreign' | 'refusal' | 'http-error' = 'valid';
    const tls = createTlsServer(
      { key: await readFile(keyPath), cert: await readFile(certificatePath) },
      (request, response) => {
        void (async () => {
          assert.equal(request.url, '/v1/responses');
          assert.equal(request.method, 'POST');
          assert.equal(request.headers.authorization, 'Bearer owned-synthetic-token');
          const parts: Buffer[] = [];
          let length = 0;
          for await (const part of request) {
            const bytes = Buffer.from(part as Uint8Array);
            length += bytes.length;
            assert.ok(length < 1048576);
            parts.push(bytes);
          }
          const body = JSON.parse(Buffer.concat(parts).toString('utf8')) as {
            model: string;
            store: boolean;
            stream: boolean;
            tools: unknown[];
            input: { content: { text: string }[] }[];
          };
          assert.equal(body.store, false);
          assert.equal(body.stream, false);
          assert.deepEqual(body.tools, []);
          const owned = JSON.parse(body.input[0]!.content[0]!.text) as {
            criteria: { id: string }[];
            context: { segments: { id: string; text: string }[] };
          };
          const first = owned.context.segments[0]!;
          assert.ok(first.text.length > 0);
          submissions++;
          response.writeHead(mode === 'http-error' ? 429 : 200, {
            'Content-Type': 'application/json',
            'x-request-id': `owned-trace-${submissions}`,
          });
          if (mode === 'http-error') {
            response.end(
              '{"error":{"type":"synthetic_limit","message":"owned private diagnostic"}}',
            );
            return;
          }
          const output = {
            schemaVersion: 1,
            assessments: owned.criteria.map((criterion) => ({
              criterionId: criterion.id,
              outcome: 'evidenced-issue',
              explanation: 'Owned synthetic issue for engineering verification.',
              limitations: ['Synthetic response; no legal-quality claim.'],
              citations: [
                {
                  segmentId: mode === 'foreign' ? `seg-${'0'.repeat(64)}` : first.id,
                  quote: first.text,
                },
              ],
              suggestion: {
                title: 'Owned synthetic suggestion',
                details: 'A lawyer should inspect this synthetic clause.',
              },
            })),
          };
          response.end(
            JSON.stringify({
              object: 'response',
              id: `resp_owned_${submissions}`,
              model: body.model,
              status: 'completed',
              error: null,
              incomplete_details: null,
              output: [
                { type: 'reasoning', id: 'rs_owned', summary: [] },
                {
                  type: 'message',
                  role: 'assistant',
                  status: 'completed',
                  content: [
                    mode === 'refusal'
                      ? { type: 'refusal', refusal: 'Owned synthetic refusal' }
                      : { type: 'output_text', text: JSON.stringify(output), annotations: [] },
                  ],
                },
              ],
              usage: { input_tokens: 20, output_tokens: 4, total_tokens: 24 },
            }),
          );
        })().catch(() => response.destroy());
      },
    );
    tls.listen(0, '127.0.0.1');
    await once(tls, 'listening');
    const address = tls.address();
    assert.ok(address && typeof address !== 'string');
    const profile = parseProcessingConfiguration({
      schemaVersion: 1,
      profiles: [
        {
          ...syntheticProcessingConfiguration.profiles[0],
          endpoint: `https://127.0.0.1:${address.port}/v1/responses`,
          reviewBudget: {
            currency: 'EUR',
            reservationMicros: 100000,
            maxOutstandingMicros: 400000,
            maxConcurrentInvocations: 2,
          },
        },
      ],
    })[0]!;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const url = new URL(connectionString);
      url.pathname = `/${databaseName}`;
      owner = new Pool({ connectionString: url.toString(), max: 8 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      url.username = 'legal_workbench_app';
      const appConnection = url.toString();
      application = new Pool({ connectionString: appConnection, max: 8 });
      const fixture = () => createModelReviewFixture(owner!, application!, profile);
      const runWorker = () => worker(appConnection, profile, directory, certificatePath);

      await t.test(
        'explicit availability, legacy isolation and restart after receipt cause exactly one TLS submission',
        async () => {
          const f = await fixture();
          api = await startApi(application!, f, false);
          const path = `/api/v2/matters/${f.matter.id}/reviews/${f.review.id}/runs`;
          const workspacePath = `/api/v2/matters/${f.matter.id}/reviews/${f.review.id}/assessment-workspace`;
          const disabled = parseContract(
            'assessment-workspace-response',
            await (await api.request(workspacePath)).json(),
          ).workspace;
          assert.equal(disabled.executionEnabled, false);
          assert.deepEqual(disabled.profiles, []);
          assert.deepEqual(disabled.results, []);
          assert.equal((await api.request(path, f.input)).status, 503);
          await api.close();
          api = await startApi(application!, f);
          assert.equal((await api.request(workspacePath, undefined, false)).status, 401);
          assert.equal(
            (await api.request(workspacePath.replace(f.review.id, randomUUID()))).status,
            404,
          );
          assert.equal((await api.request(workspacePath, {})).status, 404);
          const allowed = parseContract(
            'assessment-workspace-response',
            await (await api.request(workspacePath)).json(),
          ).workspace;
          assert.equal(allowed.executionEnabled, true);
          assert.equal(allowed.supportedInputSet, true);
          assert.equal(allowed.profiles[0]?.processingAllowed, true);
          assert.equal(allowed.profiles[0]?.processingReason, 'allowed');
          for (const privateField of [
            'endpoint',
            'accountBinding',
            'credentialEnvironmentVariable',
          ])
            assert.ok(!JSON.stringify(allowed).includes(privateField));
          assert.equal(
            allowed.profiles[0]?.declaredProcessingLocation,
            f.profile.processingLocation,
          );
          assert.equal(allowed.profiles[0]?.dataPolicyReference, f.profile.dataPolicyReference);
          assert.equal(allowed.profiles[0]?.storeResponses, false);
          const processingScope = {
            firmId: f.principal.firmId,
            matterId: f.matter.id,
            documentVersionId: f.sources[1].documentVersionId,
            profileId: profile.id,
            configurationSha256: profile.configurationSha256,
          };
          await f.operator.setSource(
            {
              ...processingScope,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned workspace permission test',
          );
          const denied = parseContract(
            'assessment-workspace-response',
            await (await api.request(workspacePath)).json(),
          ).workspace;
          assert.equal(denied.profiles[0]?.processingAllowed, false);
          assert.equal(denied.profiles[0]?.processingReason, 'approval-required');
          await f.operator.setSource(
            {
              ...processingScope,
              active: true,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned workspace permission restore',
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.model_review_budget_reservations WHERE firm_id=$1',
                [f.principal.firmId],
              )
            ).rowCount,
            0,
            'Readiness does not reserve budget or start work.',
          );
          const { configurationSha256: discardedFingerprint, ...descriptor } = f.profile;
          void discardedFingerprint;
          const changedProfile = parseProcessingConfiguration({
            schemaVersion: 1,
            profiles: [{ ...descriptor, model: 'synthetic-reconfigured-model' }],
          })[0]!;
          const changedScope = {
            firmId: f.principal.firmId,
            profileId: changedProfile.id,
            configurationSha256: changedProfile.configurationSha256,
            active: true,
          };
          await f.operator.setProfile(
            { ...changedScope, expectedRevision: await f.operator.getRevision(f.principal.firmId) },
            'Owned changed processor approval',
          );
          await f.operator.setMatter(
            {
              ...changedScope,
              principalId: f.principal.id,
              matterId: f.matter.id,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned changed matter approval',
          );
          for (const source of f.sources)
            await f.operator.setSource(
              {
                ...changedScope,
                matterId: f.matter.id,
                documentVersionId: source.documentVersionId,
                expectedRevision: await f.operator.getRevision(f.principal.firmId),
              },
              'Owned changed source approval',
            );
          const previousCookie = api.cookie;
          await api.close();
          api = await startApi(
            application!,
            { ...f, profile: changedProfile },
            true,
            previousCookie,
          );
          const changedWorkspace = parseContract(
            'assessment-workspace-response',
            await (await api.request(workspacePath)).json(),
          ).workspace;
          assert.equal(changedWorkspace.profiles[0]?.processingAllowed, true);
          assert.equal(changedWorkspace.profiles[0]?.model, changedProfile.model);
          const changedResponse = await api.request(path, f.input, true, {
            'If-Match': `"${f.profile.configurationSha256}"`,
          });
          assert.equal(changedResponse.status, 412);
          assert.equal(
            ((await changedResponse.json()) as { error: { code: string } }).error.code,
            'PROCESSOR_CHANGED',
          );
          for (const condition of [
            '*',
            f.profile.configurationSha256,
            `W/"${f.profile.configurationSha256}"`,
            `"${f.profile.configurationSha256}", "${changedProfile.configurationSha256}"`,
          ])
            assert.equal(
              (await api.request(path, f.input, true, { 'If-Match': condition })).status,
              400,
            );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.model_review_runs WHERE firm_id=$1', [
                f.principal.firmId,
              ])
            ).rowCount,
            0,
            'A changed processor precondition creates no run even when its new fingerprint is approved.',
          );
          await api.close();
          api = await startApi(application!, f, true, previousCookie);
          assert.equal((await api.request(path, f.input, false)).status, 401);
          const queued = await api.request(path, f.input, true, {
            'If-Match': `"${f.profile.configurationSha256}"`,
          });
          assert.equal(queued.status, 202);
          const run = parseContract('assessment-run-response', await queued.json()).run;
          const requestPath = `${path}/${run.id}/request-summary`;
          const frozenRequest = parseContract(
            'assessment-run-request-response',
            await (await api.request(requestPath)).json(),
          ).request;
          assert.deepEqual(frozenRequest.criteria, f.input.criteria);
          assert.deepEqual(
            frozenRequest.inputs,
            f.input.inputs.map((input) => ({
              ...input,
              extractionVersionId: f.sources.find(
                (source) => source.documentVersionId === input.documentVersionId,
              )!.extractionVersionId,
            })),
          );
          assert.equal(frozenRequest.reviewRevision, 0);
          assert.equal(frozenRequest.idempotencyKey, f.input.idempotencyKey);
          assert.equal(frozenRequest.requestedModel, profile.model);
          assert.ok(!JSON.stringify(frozenRequest).includes('manifest'));
          assert.equal(
            parseContract(
              'assessment-run-response',
              await (await api.request(path, f.input)).json(),
            ).run.id,
            run.id,
          );
          assert.equal(
            (await api.request(`/api/matters/${f.matter.id}/reviews/${f.review.id}/runs/${run.id}`))
              .status,
            404,
          );
          const before = submissions;
          await runWorker();
          assert.equal(submissions, before + 1);
          let status = parseContract(
            'assessment-run-response',
            await (await api.request(`${path}/${run.id}`)).json(),
          ).run;
          assert.equal(status.phase, 'response-recorded');
          assert.equal(status.status, 'queued');
          const cookie = api.cookie;
          await api.close();
          api = await startApi(application!, f, true, cookie);
          await runWorker();
          assert.equal(submissions, before + 1);
          status = parseContract(
            'assessment-run-response',
            await (await api.request(`${path}/${run.id}`)).json(),
          ).run;
          assert.equal(status.status, 'completed');
          assert.equal(status.phase, 'published');
          assert.ok(status.resultId);
          const resultPath = `/api/v2/matters/${f.matter.id}/reviews/${f.review.id}/assessments/${status.resultId}`;
          const result = parseContract(
            'assessment-result-response',
            await (await api.request(resultPath)).json(),
          ).result;
          assert.equal(result.assessments.length, 1);
          assert.ok(result.assessments[0]!.spanIds.length);
          assert.match(result.providerResponseId, /^resp_owned_/);
          assert.match(result.providerRequestId!, /^owned-trace-/);
          assert.deepEqual(result.usage, { inputTokens: 20, outputTokens: 4 });
          assert.equal(result.warnings.length, 2);
          const manual = parseContract(
            'review-response',
            await (await api.request(`/api/matters/${f.matter.id}/reviews/${f.review.id}`)).json(),
          ).review;
          assert.equal(manual.review.revision, 0);
          assert.deepEqual(manual.findings, []);
          const promotion = {
            criterionId: f.input.criteria[0]!.id,
            title: 'Human annotation',
            details: 'Human-reviewed synthetic annotation.',
            expectedReviewRevision: 0,
            idempotencyKey: randomUUID(),
          };
          const promoted = await api.request(`${resultPath}/promotions`, promotion);
          assert.equal(promoted.status, 201);
          const receipt = parseContract('assessment-promotion-response', await promoted.json());
          assert.equal(receipt.review.review.revision, 1);
          assert.equal(receipt.review.findings[0]!.createdBy, f.principal.id);
          const retried = parseContract(
            'assessment-promotion-response',
            await (await api.request(`${resultPath}/promotions`, promotion)).json(),
          );
          assert.equal(retried.provenance.findingId, receipt.provenance.findingId);
          const persistedWorkspace = parseContract(
            'assessment-workspace-response',
            await (await api.request(workspacePath)).json(),
          ).workspace;
          assert.equal(persistedWorkspace.results[0]?.id, result.id);
          assert.equal(
            persistedWorkspace.results[0]?.returnedModel,
            result.processor.returnedModel,
          );
          assert.equal(persistedWorkspace.resultsTruncated, false);
          assert.deepEqual(persistedWorkspace.promotions, [receipt.provenance]);
          assert.equal(
            parseContract(
              'assessment-run-request-response',
              await (await api.request(requestPath)).json(),
            ).request.reviewRevision,
            0,
            'Manual promotion does not rewrite submitted context.',
          );
          const colleague = await new IdentityRepository(owner!).provisionPrincipal(
            {
              id: randomUUID(),
              firmId: f.principal.firmId,
              displayName: 'Owned synthetic assessment collaborator',
            },
            'Owned workspace fixture',
          );
          await owner!.query(
            'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
            [f.matter.id, colleague.id, f.principal.firmId],
          );
          for (const source of f.sources)
            await owner!.query(
              'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
              [source.documentVersionId, f.matter.id, colleague.id, f.principal.firmId],
            );
          const colleagueApi = await startApi(application!, { ...f, principal: colleague }, false);
          try {
            const shared = parseContract(
              'assessment-workspace-response',
              await (await colleagueApi.request(workspacePath)).json(),
            ).workspace;
            assert.equal(shared.executionEnabled, false);
            assert.deepEqual(shared.profiles, []);
            assert.deepEqual(shared.results, persistedWorkspace.results);
            assert.deepEqual(shared.promotions, [receipt.provenance]);
            assert.equal((await colleagueApi.request(resultPath)).status, 200);
            assert.equal(
              (await colleagueApi.request(requestPath)).status,
              404,
              'Frozen submitted parameters remain initiating-principal only.',
            );
            assert.deepEqual(
              parseContract('assessment-run-list', await (await colleagueApi.request(path)).json())
                .runs,
              [],
            );
            await owner!.query(
              'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
              [colleague.id, f.sources[1].documentVersionId],
            );
            assert.equal((await colleagueApi.request(workspacePath)).status, 404);
            assert.equal((await colleagueApi.request(resultPath)).status, 404);
          } finally {
            await colleagueApi.close();
          }
          assert.equal(
            (
              await api.request(`${resultPath}/promotions`, {
                ...promotion,
                details: 'Changed retry',
              })
            ).status,
            409,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          assert.equal((await api.request(resultPath)).status, 404);
          assert.equal((await api.request(`${path}/${run.id}`)).status, 404);
          assert.equal((await api.request(requestPath)).status, 404);
          assert.equal((await api.request(workspacePath)).status, 404);
          assert.equal((await api.request(`${resultPath}/promotions`, promotion)).status, 404);
          await api.close();
          api = undefined;
        },
      );

      for (const scenario of ['foreign', 'refusal', 'http-error'] as const)
        await t.test(
          `a ${scenario} response is retained and fails without a result or repair inference`,
          async () => {
            const f = await fixture();
            mode = scenario;
            api = await startApi(application!, f);
            const path = `/api/v2/matters/${f.matter.id}/reviews/${f.review.id}/runs`;
            const queued = await api.request(path, f.input);
            assert.equal(queued.status, 202);
            const run = parseContract('assessment-run-response', await queued.json()).run;
            const before = submissions;
            await runWorker();
            await runWorker();
            assert.equal(submissions, before + 1);
            const status = parseContract(
              'assessment-run-response',
              await (await api.request(`${path}/${run.id}`)).json(),
            ).run;
            assert.equal(status.status, 'failed');
            assert.equal(status.resultId, undefined);
            assert.equal(
              status.errorCode,
              scenario === 'foreign'
                ? 'INVALID_EVIDENCE'
                : scenario === 'refusal'
                  ? 'PROVIDER_REFUSAL'
                  : 'PROVIDER_ERROR',
            );
            await runWorker();
            assert.equal(submissions, before + 1);
            await api.close();
            api = undefined;
            mode = 'valid';
          },
        );
    } finally {
      await api?.close();
      await close(tls);
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
      await rm(directory, { recursive: true, force: true });
    }
  },
);
