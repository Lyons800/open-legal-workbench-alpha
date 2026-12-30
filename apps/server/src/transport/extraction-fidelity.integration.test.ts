import { ReviewTables } from '../application/review-tables.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { Tasks } from '../application/tasks.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import pg from 'pg';
import {
  FIDELITY_DIMENSIONS,
  parseContract,
  type CreateFidelityReviewInput,
  type DocumentDetail,
  type FidelityWorkspace,
} from '@open-legal-workbench/contracts';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { Assessments } from '../application/assessments.js';
import { IngestionWorker } from '../application/ingestion-worker.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Reviews } from '../application/reviews.js';
import { Workbench } from '../application/workbench.js';
import { DOCX_MEDIA_TYPE, extractDocument } from '../infrastructure/documents/extractor.js';
import { Authentication } from '../infrastructure/identity/index.js';
import {
  decodeAssessmentResponse,
  planAssessmentDispatch,
} from '../infrastructure/models/responses.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import { commitAuthoredPdfFixture } from '../test-support/pdf-ingestion.js';
import { createHttpServer } from './http.js';
import { validateFidelityExport } from '../modules/extraction-fidelity/index.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

async function start(pool: pg.Pool, principalId: string) {
  const ingestions = new IngestionRepository(pool);
  const worker = new IngestionWorker({
    store: ingestions,
    extract: extractDocument,
    workerId: 'owned-fidelity-http-worker',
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
    assessments: new Assessments({
      store: new AssessmentRepository(pool, {
        planDispatch: planAssessmentDispatch,
        decodeReceipt: decodeAssessmentResponse,
      }),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    ingestions,
    authentication: new Authentication({
      repository: new IdentityRepository(pool),
      localDevelopmentPrincipalId: principalId,
    }),
    authenticationMode: 'local-development',
    publicOrigin: 'http://127.0.0.1:1',
    secureCookies: false,
    allowedOrigins: new Set(['http://127.0.0.1:1']),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  let cookie = '';
  const request = (path: string, body?: unknown, authenticated = true) =>
    fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: origin,
        ...(authenticated && cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10_000),
    });
  const login = async () => {
    const response = await request('/api/auth/login', {});
    assert.equal(response.status, 200);
    cookie = response.headers.get('set-cookie')!.split(';')[0]!;
  };
  const close = () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  const upload = async (
    matterId: string,
    filename: string,
    mediaType: string,
    bytes: Uint8Array,
  ) => {
    const response = await request(`/api/matters/${matterId}/documents`, {
      filename,
      mediaType,
      contentBase64: Buffer.from(bytes).toString('base64'),
    });
    assert.equal(response.status, 202);
    const { job } = parseContract('ingestion-response', await response.json());
    assert.ok(await worker.tick());
    const status = await ingestions.get(principalId, matterId, job.id);
    assert.ok(status?.documentId);
    const ready = await request(`/api/matters/${matterId}/documents/${status.documentId}`);
    assert.equal(ready.status, 200);
    return parseContract('document-response', await ready.json()).document;
  };
  return { request, login, close, upload };
}
function submission(workspace: FidelityWorkspace): CreateFidelityReviewInput {
  return {
    requestId: randomUUID(),
    binding: structuredClone(workspace.binding),
    scope: {
      revisionState: 'insertions-included-deletions-omitted',
      revisionNotes: 'No field refresh.',
      contentScope: 'Owned synthetic body comparison.',
    },
    display: { limitationsAcknowledged: true },
    review: {
      completion: 'partial',
      coverage: 'sample',
      application: { name: 'Synthetic browser observation', version: '1' },
      revisionView: 'no-markup',
      revisionNotes: 'Bound preview.',
      originalOpened: true,
      extractedTextRead: true,
      warningsReviewed: true,
      comparedExactOriginal: true,
      checks: FIDELITY_DIMENSIONS.map((dimension) => ({
        dimension,
        status: 'not-assessed',
        reason: '',
      })),
      findings: [],
      notes: '',
    },
  };
}

test(
  'web extraction fidelity reauthorizes exact DOCX material and appends bound human history',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use isolated PostgreSQL runner');
    const address = new URL(connectionString);
    const databaseName = `legal_fidelity_${randomUUID().replaceAll('-', '')}`;
    const admin = new pg.Pool({ connectionString });
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      api: Awaited<ReturnType<typeof start>> | undefined,
      otherApi: Awaited<ReturnType<typeof start>> | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      address.pathname = '/' + databaseName;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      const principal = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Synthetic fidelity reviewer',
      };
      const colleague = {
        id: randomUUID(),
        firmId: principal.firmId,
        displayName: 'Synthetic restricted reviewer',
      };
      await new WorkbenchRepository(owner).bootstrapDevelopmentIdentity(principal);
      await new IdentityRepository(owner).provisionPrincipal(colleague, 'owned-fidelity-test');
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 8 });
      api = await start(app, principal.id);
      otherApi = await start(app, colleague.id);
      const repository = new WorkbenchRepository(app);
      const matter = await repository.createMatter(principal.id, {
        id: randomUUID(),
        reference: 'FIDELITY',
        title: 'Synthetic fidelity matter',
        jurisdiction: 'ireland',
      });
      const foreign = await repository.createMatter(principal.id, {
        id: randomUUID(),
        reference: 'OTHER',
        title: 'Separate synthetic matter',
        jurisdiction: 'ireland',
      });
      const original = await readFile(
        new URL(
          '../../../../experiments/document-engines/fixtures/04-unicode-composed.docx',
          import.meta.url,
        ),
      );
      let document: DocumentDetail;
      let workspace: FidelityWorkspace;
      let request: CreateFidelityReviewInput;
      let recordId: string;
      const base = () => `/api/matters/${matter.id}/documents/${document.id}`;
      await t.test(
        'authenticated actual DOCX ingestion and exact comparison workspace retain separate identities',
        async () => {
          assert.equal(
            (
              await api!.request(
                `/api/matters/${matter.id}/documents/${randomUUID()}/fidelity`,
                undefined,
                false,
              )
            ).status,
            401,
          );
          await api!.login();
          await otherApi!.login();
          document = await api!.upload(matter.id, 'owned-fidelity.docx', DOCX_MEDIA_TYPE, original);
          const response = await api!.request(base() + '/fidelity');
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          workspace = parseContract('fidelity-workspace', await response.json());
          assert.deepEqual(workspace.document, document);
          assert.equal(workspace.binding.documentContentSha256, sha256(original));
          assert.equal(workspace.binding.extractionVersionId, document.extractionVersion.id);
          assert.deepEqual(workspace.records, []);
          const snapshot = parseContract(
            'fidelity-export',
            await (await api!.request(base() + '/fidelity-export')).json(),
          );
          assert.deepEqual(validateFidelityExport(snapshot, sha256).records, []);
          assert.deepEqual(snapshot.document, document);
          const bytes = await api!.request(base() + '/original');
          assert.equal(bytes.status, 200);
          assert.deepEqual(Buffer.from(await bytes.arrayBuffer()), original);
        },
      );
      await t.test(
        'DOCX fidelity routes conceal an authorized PDF and retain exact DOCX access',
        async () => {
          const pdf = await commitAuthoredPdfFixture(app!, principal.id, matter.id);
          const pdfBase = `/api/matters/${matter.id}/documents/${pdf.staging.documentVersionId}`;
          for (const client of [api!, otherApi!]) {
            assert.equal((await client.request(pdfBase + '/fidelity')).status, 404);
            assert.equal((await client.request(pdfBase + '/fidelity-export')).status, 404);
            assert.equal(
              (await client.request(pdfBase + '/fidelity-reviews', submission(workspace))).status,
              404,
            );
          }
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.extraction_fidelity_reviews WHERE document_version_id=$1',
                [pdf.staging.documentVersionId],
              )
            ).rowCount,
            0,
          );
          assert.equal((await api!.request(base() + '/fidelity')).status, 200);
          assert.equal((await api!.request(base() + '/fidelity-export')).status, 200);
        },
      );
      await t.test(
        'preview resource isolates styles, blocks scripts and connections and keeps parent CSP strict',
        async () => {
          const response = await api!.request('/document-preview.html', undefined, false);
          assert.equal(response.status, 200);
          const csp = response.headers.get('content-security-policy')!;
          assert.ok(csp.includes("script-src 'none'"));
          assert.ok(csp.includes("connect-src 'none'"));
          assert.ok(csp.includes("style-src 'unsafe-inline'"));
          assert.ok(csp.includes("frame-ancestors 'self'"));
          assert.ok(!(await response.text()).includes('<script'));
          const parent = await api!.request('/api/session');
          const parentCsp = parent.headers.get('content-security-policy')!;
          assert.ok(parentCsp.includes("frame-src 'self'"));
          assert.ok(!parentCsp.includes('unsafe-inline'));
        },
      );
      await t.test(
        'concurrent same-token retries append one immutable record with one outbox receipt',
        async () => {
          request = submission(workspace);
          const responses = await Promise.all([
            api!.request(base() + '/fidelity-reviews', request),
            api!.request(base() + '/fidelity-reviews', request),
          ]);
          for (const response of responses) assert.equal(response.status, 201);
          const records = await Promise.all(
            responses.map(
              async (response) =>
                parseContract('fidelity-review-response', await response.json()).record,
            ),
          );
          assert.deepEqual(records[0], records[1]);
          recordId = records[0]!.id;
          assert.equal(records[0]!.createdBy, principal.id);
          assert.equal(records[0]!.status, 'partial');
          assert.equal(records[0]!.humanReview, 'scope-specific-self-attestation');
          const count = await owner!.query<{ count: number }>(
            "SELECT count(*)::integer AS count FROM workbench.outbox WHERE event_type='extraction-fidelity.review-recorded' AND aggregate_id=$1",
            [document.id],
          );
          assert.equal(count.rows[0]!.count, 1);
        },
      );
      await t.test(
        'changed retry arguments, stale binding and client-authored attribution are rejected without payload disclosure',
        async () => {
          const changed = structuredClone(request);
          changed.review.notes = 'Private mutation sentinel';
          const conflict = await api!.request(base() + '/fidelity-reviews', changed);
          assert.equal(conflict.status, 409);
          assert.ok(!(await conflict.text()).includes(changed.review.notes));
          const stale = submission(workspace);
          stale.binding.extractionTextSha256 = 'a'.repeat(64);
          assert.equal((await api!.request(base() + '/fidelity-reviews', stale)).status, 409);
          assert.equal(
            (
              await api!.request(base() + '/fidelity-reviews', {
                ...submission(workspace),
                createdBy: colleague.id,
              })
            ).status,
            400,
          );
        },
      );
      await t.test(
        'discrepancy records append alongside earlier observations and invalid completed reviews are rejected',
        async () => {
          const discrepancy = submission(workspace);
          discrepancy.review.checks[0]!.status = 'discrepancy';
          discrepancy.review.checks[0]!.reason = 'Owned synthetic difference.';
          discrepancy.review.findings = [
            {
              id: randomUUID(),
              dimension: 'body-and-unicode',
              severity: 'material',
              originalLocator: 'Opening paragraph',
              description: 'Owned synthetic omission.',
              extractionEvidence: null,
            },
          ];
          const response = await api!.request(base() + '/fidelity-reviews', discrepancy);
          assert.equal(response.status, 201);
          assert.equal(
            parseContract('fidelity-review-response', await response.json()).record.status,
            'discrepancies-recorded',
          );
          const invalid = submission(workspace);
          invalid.review.completion = 'complete';
          assert.equal((await api!.request(base() + '/fidelity-reviews', invalid)).status, 422);
          const history = parseContract(
            'fidelity-workspace',
            await (await api!.request(base() + '/fidelity')).json(),
          );
          assert.equal(history.records.length, 2);
          assert.ok(
            history.records.some((record) => record.id === recordId && record.status === 'partial'),
          );
          await assert.rejects(
            app!.query(
              'UPDATE workbench.extraction_fidelity_reviews SET metadata=metadata WHERE id=$1',
              [recordId],
            ),
            (error: unknown) =>
              !!error && typeof error === 'object' && 'code' in error && error.code === '42501',
          );
          await assert.rejects(
            owner!.query('DELETE FROM workbench.extraction_fidelity_reviews WHERE id=$1', [
              recordId,
            ]),
            (error: unknown) =>
              !!error && typeof error === 'object' && 'code' in error && error.code === '55000',
          );
        },
      );
      await t.test(
        'authorized exports retain all opinions and exact immutable source bindings without admission',
        async () => {
          const response = await api!.request(base() + '/fidelity-export');
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const snapshot = parseContract('fidelity-export', await response.json());
          assert.deepEqual(validateFidelityExport(snapshot, sha256), snapshot);
          assert.equal(snapshot.exportedBy, principal.id);
          assert.equal(snapshot.binding.documentVersionId, document.id);
          assert.equal(snapshot.binding.documentContentSha256, sha256(original));
          assert.equal(snapshot.binding.extractionVersionId, document.extractionVersion.id);
          assert.deepEqual(
            snapshot.records.map((record) => record.status),
            ['partial', 'discrepancies-recorded'],
          );
          assert.equal(snapshot.semantics.admission, 'not-assessed');
          const history = parseContract(
            'fidelity-workspace',
            await (await api!.request(base() + '/fidelity')).json(),
          );
          assert.deepEqual(snapshot.records, history.records);
          assert.equal(
            (await api!.request(base() + '/fidelity-export', undefined, false)).status,
            401,
          );
        },
      );
      await t.test(
        'cross-matter and denied source access reveal no comparison history or original bytes',
        async () => {
          assert.equal(
            (await api!.request(`/api/matters/${foreign.id}/documents/${document.id}/fidelity`))
              .status,
            404,
          );
          assert.equal(
            (
              await api!.request(
                `/api/matters/${foreign.id}/documents/${document.id}/fidelity-export`,
              )
            ).status,
            404,
          );
          for (const suffix of ['/fidelity', '/original', '/fidelity-export'])
            assert.equal((await otherApi!.request(base() + suffix)).status, 404);
          assert.equal(
            (await otherApi!.request(base() + '/fidelity-reviews', request)).status,
            404,
          );
        },
      );
      await t.test(
        'revocation blocks reads, writes and previously successful idempotency replays',
        async () => {
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [document.id, principal.id],
          );
          for (const suffix of ['/fidelity', '/original', '/fidelity-export'])
            assert.equal((await api!.request(base() + suffix)).status, 404);
          assert.equal((await api!.request(base() + '/fidelity-reviews', request)).status, 404);
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [document.id, principal.id],
          );
          assert.equal((await api!.request(base() + '/fidelity-reviews', request)).status, 201);
        },
      );
      await t.test(
        'plaintext sources keep their existing semantics and do not acquire DOCX fidelity records',
        async () => {
          const plain = await api!.upload(
            matter.id,
            'owned.txt',
            'text/plain',
            Buffer.from('Owned plain source.'),
          );
          assert.equal(
            (await api!.request(`/api/matters/${matter.id}/documents/${plain.id}/fidelity`)).status,
            404,
          );
          assert.equal(
            (await api!.request(`/api/matters/${matter.id}/documents/${plain.id}/fidelity-export`))
              .status,
            404,
          );
        },
      );
    } finally {
      await api?.close();
      await otherApi?.close();
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
