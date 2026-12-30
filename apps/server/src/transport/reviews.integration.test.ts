import { ReviewTables } from '../application/review-tables.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { Tasks } from '../application/tasks.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createSocketServer } from 'node:net';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  parseContract,
  type DocumentDetail,
  type ReviewDetail,
  type SourceSpan,
} from '@open-legal-workbench/contracts';
import { IngestionWorker } from '../application/ingestion-worker.js';
import { Reviews } from '../application/reviews.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Assessments } from '../application/assessments.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { Workbench } from '../application/workbench.js';
import { DOCX_MEDIA_TYPE, extractDocument } from '../infrastructure/documents/extractor.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { migrate, WorkbenchRepository } from '../infrastructure/postgres/index.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { createHttpServer } from './http.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const sourceText = 'Éire e\u0301 ≠ é 😀: the notice period is 30 days.';

async function availablePort(): Promise<number> {
  const reservation = createSocketServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const address = reservation.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((accept, reject) =>
    reservation.close((error) => (error ? reject(error) : accept())),
  );
  return port;
}

async function start(pool: pg.Pool, principalId: string, initialCookie = '') {
  const origin = `http://127.0.0.1:${await availablePort()}`;
  const ingestions = new IngestionRepository(pool);
  const worker = new IngestionWorker({
    store: ingestions,
    extract: extractDocument,
    workerId: 'review-http-test-worker',
  });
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
    ingestions,
    authentication: new Authentication({
      repository: new IdentityRepository(pool),
      localDevelopmentPrincipalId: principalId,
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
  server.listen(Number(new URL(origin).port), '127.0.0.1');
  await once(server, 'listening');
  let cookie = initialCookie;
  async function request(path: string, body?: unknown, authenticated = true, rawBody?: string) {
    return fetch(`${origin}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: origin,
        ...(authenticated && cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: rawBody ?? JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    });
  }
  async function login() {
    const response = await request('/api/auth/login', {});
    assert.equal(response.status, 200);
    const setCookie = response.headers.get('set-cookie');
    assert.ok(setCookie, 'Login must establish an opaque session');
    cookie = setCookie.split(';')[0]!;
    assert.ok(cookie.length > 32);
  }
  async function error(response: Response, status: number) {
    assert.equal(response.status, status);
    const text = await response.text();
    assert.ok(!text.includes(sourceText), 'An error must not expose source contents');
    assert.ok(!text.includes('Compare every input'), 'An error must not expose playbook text');
    assert.ok(
      !/workbench\.|SELECT\s|INSERT\s|postgresql:|Traceback|at\s+file:\/\//i.test(text),
      'An error must not expose SQL, connection information, or stacks',
    );
    const token = cookie.slice(cookie.indexOf('=') + 1);
    assert.ok(!token || !text.includes(token), 'An error must not expose credentials');
    const value: unknown = JSON.parse(text);
    assert.ok(value && typeof value === 'object' && 'error' in value);
  }
  async function upload(
    matterId: string,
    filename: string,
    mediaType: string,
    bytes: Uint8Array,
  ): Promise<DocumentDetail> {
    const queued = await request(`/api/matters/${matterId}/documents`, {
      filename,
      mediaType,
      contentBase64: Buffer.from(bytes).toString('base64'),
    });
    assert.equal(queued.status, 202);
    const { job } = parseContract('ingestion-response', await queued.json());
    assert.ok(await worker.tick());
    const status = parseContract(
      'ingestion-response',
      await (await request(`/api/matters/${matterId}/ingestions/${job.id}`)).json(),
    ).job;
    assert.equal(status.status, 'succeeded');
    assert.ok(status.documentId);
    return parseContract(
      'document-response',
      await (await request(`/api/matters/${matterId}/documents/${status.documentId}`)).json(),
    ).document;
  }
  async function evidence(matterId: string, document: DocumentDetail): Promise<SourceSpan> {
    const response = await request(`/api/matters/${matterId}/documents/${document.id}/evidence`, {
      startByte: 0,
      endByte: Buffer.byteLength(document.extractionVersion.normalizedText),
    });
    assert.equal(response.status, 201);
    return parseContract('evidence-response', await response.json()).evidence;
  }
  async function close() {
    await new Promise<void>((accept, reject) => {
      server.close((error) => (error ? reject(error) : accept()));
      server.closeAllConnections();
    });
  }
  return { request, login, error, upload, evidence, close, sessionCookie: () => cookie };
}

test('HTTP reviews preserve exact inputs, human decisions and inherited source restrictions', async (t) => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Use the isolated PostgreSQL runner; no default DB is allowed');
  const databaseUrl = new URL(connectionString);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(databaseUrl.hostname));
  const admin = new pg.Pool({ connectionString });
  const databaseName = `legal_reviews_http_${randomUUID().replaceAll('-', '')}`;
  databaseUrl.pathname = `/${databaseName}`;
  const applicationUrl = new URL(databaseUrl);
  applicationUrl.username = 'legal_workbench_app';
  let pool: pg.Pool | undefined;
  let applicationPool: pg.Pool | undefined;
  let api: Awaited<ReturnType<typeof start>> | undefined;
  let colleagueApi: Awaited<ReturnType<typeof start>> | undefined;
  let databaseCreated = false;
  const principal = { id: randomUUID(), firmId: randomUUID(), displayName: 'Synthetic Reviewer' };
  const colleague = {
    id: randomUUID(),
    firmId: principal.firmId,
    displayName: 'Synthetic Colleague',
  };
  let matterId = '';
  let otherMatterId = '';
  let contract: DocumentDetail;
  let amendment: DocumentDetail;
  let foreignDocument: DocumentDetail;
  let citedSpan: SourceSpan;
  let foreignSpan: SourceSpan;
  let detail: ReviewDetail;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    pool = new pg.Pool({ connectionString: databaseUrl.toString(), max: 6 });
    await migrate(pool);
    await new WorkbenchRepository(pool).bootstrapDevelopmentIdentity(principal);
    await new IdentityRepository(pool).provisionPrincipal(colleague, 'synthetic-review-test');
    await prepareApplicationRole(pool);
    applicationPool = new pg.Pool({ connectionString: applicationUrl.toString(), max: 8 });
    api = await start(applicationPool, principal.id);
    colleagueApi = await start(applicationPool, colleague.id);

    await t.test(
      'authenticated intake produces real TXT/DOCX inputs and stored exact evidence',
      async () => {
        await api!.error(
          await api!.request(`/api/matters/${randomUUID()}/reviews`, undefined, false),
          401,
        );
        await api!.login();
        await colleagueApi!.login();
        for (const [reference, title] of [
          ['REVIEW', 'Synthetic contract review'],
          ['OTHER', 'Separate synthetic matter'],
        ]) {
          const response = await api!.request('/api/matters', {
            reference,
            title,
            jurisdiction: 'ireland',
          });
          assert.equal(response.status, 201);
          const created = parseContract('matter-response', await response.json()).matter;
          if (reference === 'REVIEW') matterId = created.id;
          else otherMatterId = created.id;
        }
        contract = await api!.upload(
          matterId,
          'owned-contract.txt',
          'text/plain',
          Buffer.from(sourceText),
        );
        const script = fileURLToPath(
          new URL('../../../../scripts/create-synthetic-docx.py', import.meta.url),
        );
        amendment = await api!.upload(
          matterId,
          'owned-amendment.docx',
          DOCX_MEDIA_TYPE,
          execFileSync('python3', [script]),
        );
        foreignDocument = await api!.upload(
          otherMatterId,
          'other-matter.txt',
          'text/plain',
          Buffer.from('Foreign matter evidence.'),
        );
        citedSpan = await api!.evidence(matterId, contract);
        foreignSpan = await api!.evidence(otherMatterId, foreignDocument);
        assert.equal(citedSpan.quote, sourceText);
        await pool!.query(
          'INSERT INTO workbench.matter_memberships(matter_id, principal_id, firm_id) VALUES ($1,$2,$3)',
          [matterId, colleague.id, principal.firmId],
        );
        for (const document of [contract, amendment])
          await pool!.query(
            'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES ($1,$2,$3,$4)',
            [document.id, matterId, colleague.id, principal.firmId],
          );
      },
    );

    await t.test(
      'case creation freezes both exact inputs and rejects client authority/dependency fields',
      async () => {
        const input = {
          title: 'Notice review',
          documentIds: [contract.id, amendment.id],
          playbookText: 'Compare every input against the notice provision.',
        };
        for (const injected of [
          { createdBy: colleague.id },
          { inputDocuments: [] },
          { inputSetSha256: 'a'.repeat(64) },
          { revision: 99 },
        ])
          await api!.error(
            await api!.request(`/api/matters/${matterId}/reviews`, { ...input, ...injected }),
            400,
          );
        const response = await api!.request(`/api/matters/${matterId}/reviews`, input);
        assert.equal(response.status, 201);
        detail = parseContract('review-response', await response.json()).review;
        assert.equal(detail.review.createdBy, principal.id);
        assert.equal(detail.review.revision, 0);
        assert.equal(detail.review.inputDocuments.length, 2);
        for (const document of [contract, amendment]) {
          const binding = detail.review.inputDocuments.find(
            (candidate) => candidate.documentVersionId === document.id,
          );
          assert.deepEqual(binding, {
            documentVersionId: document.id,
            documentContentSha256: document.documentVersion.contentSha256,
            extractionVersionId: document.extractionVersion.id,
            extractionTextSha256: document.extractionVersion.textSha256,
          });
        }
        assert.deepEqual(detail.findings, []);
        assert.deepEqual(detail.decisions, []);
        const listed = parseContract(
          'review-list',
          await (await api!.request(`/api/matters/${matterId}/reviews`)).json(),
        );
        assert.deepEqual(
          listed.reviews.map((review) => review.id),
          [detail.review.id],
        );
      },
    );

    await t.test('one cited input does not erase the uncited amendment lineage', async () => {
      const input = {
        title: 'Notice period',
        details: 'Check the quoted notice period against the amendment.',
        spanIds: [citedSpan.id],
        expectedRevision: 0,
      };
      await api!.error(
        await api!.request(`/api/matters/${matterId}/reviews/${detail.review.id}/findings`, {
          ...input,
          createdBy: colleague.id,
        }),
        400,
      );
      const response = await api!.request(
        `/api/matters/${matterId}/reviews/${detail.review.id}/findings`,
        input,
      );
      assert.equal(response.status, 201);
      detail = parseContract('review-response', await response.json()).review;
      assert.equal(detail.review.revision, 1);
      assert.equal(detail.review.inputDocuments.length, 2);
      assert.equal(detail.findings.length, 1);
      assert.deepEqual(detail.findings[0]!.spanIds, [citedSpan.id]);
      assert.equal(detail.findings[0]!.inputSetSha256, detail.review.inputSetSha256);
      assert.equal(detail.findings[0]!.createdBy, principal.id);
    });

    await t.test(
      'additive proposal HTTP preserves exact versions, replay receipts and protected review compatibility',
      async () => {
        const created = await api!.request(`/api/matters/${matterId}/reviews`, {
          title: 'Source-bound proposal HTTP',
          documentIds: [contract.id, amendment.id],
        });
        assert.equal(created.status, 201);
        let current = parseContract('review-response', await created.json()).review;
        const base = `/api/matters/${matterId}/reviews/${current.review.id}`;
        const finding = await api!.request(`${base}/findings`, {
          title: 'Owned edit issue',
          details: 'Synthetic proposal issue.',
          spanIds: [citedSpan.id],
          expectedRevision: 0,
        });
        current = parseContract('review-response', await finding.json()).review;
        const path = `${base}/edit-proposals`;
        const input = {
          operationId: randomUUID(),
          expectedRevision: 1,
          findingId: current.findings[0]!.id,
          spanId: citedSpan.id,
          replacementText: '  Éire e\u0301 😀\r\n',
          rationale: 'Preserve exact authored content.',
        };
        await api!.error(await api!.request(path, undefined, false), 401);
        await api!.error(await api!.request(path, { ...input, createdBy: colleague.id }), 400);
        await api!.error(
          await api!.request(path, { ...input, replacementText: citedSpan.quote }),
          422,
        );
        await api!.error(await api!.request(path, { ...input, replacementText: '\ud800' }), 422);
        const made = await api!.request(path, input);
        assert.equal(made.status, 201);
        assert.equal(made.headers.get('cache-control'), 'no-store');
        const first = parseContract('edit-proposal-mutation-response', await made.json());
        assert.equal(first.workspace.versions[0]?.replacementText, input.replacementText);
        assert.deepEqual(first.workspace.proposals[0]?.target, citedSpan);
        const decided = await api!.request(`${path}/${first.receipt.proposalId}/decisions`, {
          operationId: randomUUID(),
          expectedRevision: 2,
          proposalContentVersion: 1,
          disposition: 'accepted',
        });
        assert.equal(decided.status, 201);
        const accepted = parseContract('edit-proposal-mutation-response', await decided.json());
        assert.equal(accepted.workspace.decisions[0]?.createdBy, principal.id);
        const cookie = api!.sessionCookie();
        await api!.close();
        api = await start(applicationPool!, principal.id, cookie);
        const replay = await api.request(path, input);
        assert.equal(replay.status, 201);
        const recovered = parseContract('edit-proposal-mutation-response', await replay.json());
        assert.deepEqual(recovered.receipt, first.receipt);
        assert.equal(recovered.workspace.review.revision, 3);
        await api.error(await api.request(path, { ...input, rationale: 'Changed request.' }), 409);
        await api.error(
          await api.request(`${path}/${first.receipt.proposalId}/versions`, {
            operationId: randomUUID(),
            expectedRevision: 3,
            expectedContentVersion: 2,
            replacementText: '',
            rationale: 'Delete',
          }),
          409,
        );
        const read = await api.request(path);
        assert.equal(read.status, 200);
        assert.equal(read.headers.get('cache-control'), 'no-store');
        assert.equal(
          parseContract('edit-proposal-workspace-response', await read.json()).workspace.versions
            .length,
          1,
        );
        const legacy = parseContract(
          'review-response',
          await (await api.request(base)).json(),
        ).review;
        assert.deepEqual(Object.keys(legacy).sort(), ['decisions', 'findings', 'review']);
        assert.equal(legacy.review.revision, 3);
        await pool!.query(
          'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
          [amendment.id, principal.id],
        );
        try {
          await api.error(await api.request(path), 404);
          await api.error(await api.request(path, input), 404);
        } finally {
          await pool!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [amendment.id, principal.id],
          );
        }
      },
    );

    await t.test(
      'authorized colleagues append retained/dismissed history and stale revisions conflict',
      async () => {
        const path = `/api/matters/${matterId}/reviews/${detail.review.id}/findings/${detail.findings[0]!.id}/decisions`;
        await api!.error(
          await api!.request(path, {
            expectedRevision: 1,
            disposition: 'retained',
            createdBy: colleague.id,
          }),
          400,
        );
        const retained = await api!.request(path, {
          expectedRevision: 1,
          disposition: 'retained',
          note: 'Keep this issue for review.',
        });
        assert.equal(retained.status, 201);
        detail = parseContract('review-response', await retained.json()).review;
        assert.equal(detail.review.revision, 2);
        const dismissed = await colleagueApi!.request(path, {
          expectedRevision: 2,
          disposition: 'dismissed',
          note: 'The amendment resolves the issue.',
        });
        assert.equal(dismissed.status, 201);
        detail = parseContract('review-response', await dismissed.json()).review;
        assert.equal(detail.review.revision, 3);
        assert.deepEqual(
          detail.decisions.map((decision) => decision.disposition),
          ['retained', 'dismissed'],
        );
        assert.deepEqual(
          detail.decisions.map((decision) => decision.createdBy),
          [principal.id, colleague.id],
        );
        await api!.error(
          await api!.request(path, { expectedRevision: 2, disposition: 'retained' }),
          409,
        );
        const current = parseContract(
          'review-response',
          await (await api!.request(`/api/matters/${matterId}/reviews/${detail.review.id}`)).json(),
        ).review;
        assert.equal(current.review.revision, 3);
        assert.equal(current.decisions.length, 2);
      },
    );

    await t.test(
      'unknown and cross-matter IDs are indistinguishable and cannot attach foreign evidence',
      async () => {
        await api!.error(
          await api!.request(`/api/matters/${matterId}/reviews/${randomUUID()}`),
          404,
        );
        await api!.error(
          await api!.request(`/api/matters/${otherMatterId}/reviews/${detail.review.id}`),
          404,
        );
        await api!.error(
          await api!.request(`/api/matters/${matterId}/reviews`, {
            title: 'Foreign input',
            documentIds: [contract.id, foreignDocument.id],
          }),
          404,
        );
        await api!.error(
          await api!.request(`/api/matters/${matterId}/reviews/${detail.review.id}/findings`, {
            title: 'Foreign evidence',
            details: 'This source belongs elsewhere.',
            spanIds: [foreignSpan.id],
            expectedRevision: 3,
          }),
          404,
        );
        await api!.error(
          await api!.request(
            `/api/matters/${matterId}/reviews/${detail.review.id}/findings/${randomUUID()}/decisions`,
            { expectedRevision: 3, disposition: 'retained' },
          ),
          404,
        );
      },
    );

    await t.test(
      'HTTP tasks validate bodies, persist human state and reauthorize every retry',
      async () => {
        const base = `/api/matters/${matterId}/tasks`;
        const input = {
          taskId: randomUUID(),
          operationId: randomUUID(),
          title: 'Review notice wording',
          instructions: 'Owned synthetic manual task.',
          dueOn: '2026-11-03',
          reviewId: detail.review.id,
        };
        await api!.error(await api!.request('/api/tasks', undefined, false), 401);
        await api!.error(await api!.request(base, { ...input, dueOn: '2026-02-30' }), 400);
        const response = await api!.request(base, input);
        assert.equal(response.status, 200);
        const first = parseContract('work-task-mutation', await response.json());
        assert.equal(first.task.status, 'todo');
        assert.equal(first.task.subject.kind, 'review');
        const change = {
          operationId: randomUUID(),
          expectedRevision: 1,
          title: input.title,
          instructions: input.instructions,
          status: 'done',
          dueOn: null,
        };
        const changed = await api!.request(`${base}/${input.taskId}/update`, change);
        assert.equal(changed.status, 200);
        assert.equal(parseContract('work-task-mutation', await changed.json()).task.status, 'done');
        const replay = parseContract(
          'work-task-mutation',
          await (await api!.request(base, input)).json(),
        );
        assert.equal(replay.replay, true);
        assert.equal(replay.receipt.appliedRevision, 1);
        assert.equal(replay.task.revision, 2);
        await api!.error(
          await api!.request(`${base}/${input.taskId}/update`, {
            ...change,
            operationId: randomUUID(),
          }),
          409,
        );
        await colleagueApi!.error(await colleagueApi!.request(`${base}/${input.taskId}`), 404);
        const global = parseContract(
          'work-task-list',
          await (await api!.request('/api/tasks')).json(),
        );
        assert.ok(global.tasks.some((task) => task.id === input.taskId));
        const cookie = api!.sessionCookie();
        await api!.close();
        api = await start(applicationPool!, principal.id, cookie);
        assert.equal(
          parseContract(
            'work-task-response',
            await (await api.request(`${base}/${input.taskId}`)).json(),
          ).task.status,
          'done',
        );
        await pool!.query(
          'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
          [amendment.id, principal.id],
        );
        try {
          await api.error(await api.request(`${base}/${input.taskId}`), 404);
          await api.error(await api.request(base, input), 404);
          await api.error(await api.request(`${base}/${input.taskId}/update`, change), 404);
          assert.equal(
            parseContract(
              'work-task-list',
              await (await api.request('/api/tasks')).json(),
            ).tasks.some((task) => task.id === input.taskId),
            false,
          );
        } finally {
          await pool!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [amendment.id, principal.id],
          );
        }
      },
    );

    await t.test(
      'manual table routes accept maximum valid escaped Unicode and keep body bounds explicit',
      async () => {
        const base = `/api/matters/${matterId}`;
        const questionIds = Array.from({ length: 10 }, () => randomUUID());
        const request = {
          setId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned maximal Unicode criteria',
          instructions: '😀'.repeat(4000),
          provenance: '😀'.repeat(2000),
          sourceDocumentIds: [],
          criteria: questionIds.map((id, index) =>
            index === 0
              ? { id, question: '😀'.repeat(2000), answerType: 'text' }
              : {
                  id,
                  question: '😀'.repeat(2000),
                  answerType: 'choice',
                  choices: Array.from(
                    { length: 20 },
                    (_, choice) => `${choice}${'😀'.repeat(117)}`,
                  ),
                },
          ),
        };
        const escaped = (value: unknown) =>
          JSON.stringify(value).replace(
            /[\u007f-\uffff]/g,
            (char) => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'),
          );
        const body = escaped(request);
        assert.ok(Buffer.byteLength(body) > 500_000);
        const created = await api!.request(`${base}/criteria-sets`, request, true, body);
        assert.equal(created.status, 200);
        const criteria = parseContract('review-criteria-mutation', await created.json());
        const tableRequest = {
          tableId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned Unicode boundary table',
          criteriaSetId: criteria.criteria.set.id,
          criteriaVersion: 1,
          documentIds: [contract.id],
        };
        const tableResponse = await api!.request(`${base}/review-tables`, tableRequest);
        assert.equal(tableResponse.status, 200);
        const table = parseContract('review-table-mutation', await tableResponse.json());
        const cellBase = `${base}/review-tables/${table.table.table.id}/rows/${contract.id}/cells/${questionIds[0]}`;
        const change = {
          operationId: randomUUID(),
          expectedRevision: 0,
          kind: 'answer',
          answer: {
            state: 'answered',
            value: { type: 'text', text: '😀'.repeat(4000) },
            spanIds: [citedSpan.id],
            rationale: '😀'.repeat(4000),
          },
        };
        const changed = await api!.request(`${cellBase}/change`, change, true, escaped(change));
        assert.equal(changed.status, 200);
        const saved = parseContract('review-table-mutation', await changed.json());
        assert.equal(saved.table.table.revision, 1);
        assert.equal((await api!.request(`${cellBase}/history`)).status, 200);
        await api!.error(
          await api!.request(`${base}/criteria-sets`, {}, true, ' '.repeat(1_048_577)),
          413,
        );
        await api!.error(
          await api!.request(`${cellBase}/change`, {}, true, ' '.repeat(131_073)),
          413,
        );
      },
    );

    await t.test(
      'API restart preserves the exact review, its history and its durable authenticated session',
      async () => {
        const cookie = api!.sessionCookie();
        await api!.close();
        api = await start(applicationPool!, principal.id, cookie);
        const response = await api.request(`/api/matters/${matterId}/reviews/${detail.review.id}`);
        assert.equal(response.status, 200);
        assert.deepEqual(parseContract('review-response', await response.json()).review, detail);
      },
    );

    await t.test(
      'revoking the uncited input hides the whole case and prevents new findings/decisions',
      async () => {
        await pool!.query(
          'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
          [amendment.id, principal.id],
        );
        assert.equal(
          (await api!.request(`/api/matters/${matterId}/documents/${contract.id}`)).status,
          200,
        );
        const base = `/api/matters/${matterId}/reviews/${detail.review.id}`;
        await api!.error(await api!.request(base), 404);
        const list = parseContract(
          'review-list',
          await (await api!.request(`/api/matters/${matterId}/reviews`)).json(),
        );
        assert.deepEqual(list.reviews, []);
        await api!.error(
          await api!.request(`${base}/findings`, {
            title: 'No disclosure',
            details: 'Cannot publish after revocation.',
            spanIds: [citedSpan.id],
            expectedRevision: 3,
          }),
          404,
        );
        await api!.error(
          await api!.request(`${base}/findings/${detail.findings[0]!.id}/decisions`, {
            expectedRevision: 3,
            disposition: 'retained',
          }),
          404,
        );
        const permitted = await colleagueApi!.request(base);
        assert.equal(permitted.status, 200, 'Another fully authorized reviewer retains access');
        const stillStored = parseContract('review-response', await permitted.json()).review;
        assert.equal(stillStored.review.revision, 3);
        assert.equal(stillStored.decisions.length, 2);
      },
    );
  } finally {
    try {
      await api?.close();
      await colleagueApi?.close();
    } finally {
      await cleanupTestDatabase({
        admin,
        databaseName,
        created: databaseCreated,
        pools: [applicationPool, pool],
      });
    }
  }
});
