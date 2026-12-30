import { ReviewTables } from '../application/review-tables.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { Tasks } from '../application/tasks.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer as createSocketServer } from 'node:net';
import { test } from 'node:test';
import pg from 'pg';
import { parseContract } from '@open-legal-workbench/contracts';
import { ProposalSourceBindings } from '../application/proposal-bindings.js';
import type { ProposalBindingProjectionResult } from '../modules/reviews/index.js';
import { Workbench } from '../application/workbench.js';
import { Reviews } from '../application/reviews.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Assessments } from '../application/assessments.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { WorkbenchRepository, migrate } from '../infrastructure/postgres/index.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import { DOCX_MEDIA_TYPE, extractDocument } from '../infrastructure/documents/extractor.js';
import { inspectProposalDocument } from '../infrastructure/documents/proposal-binding.js';
import { createSourceSpan } from '../modules/evidence/index.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import { createHttpServer } from './http.js';

const sha256 = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
type Inspector = (
  bytes: Uint8Array,
  start: number,
  end: number,
) => Promise<ProposalBindingProjectionResult>;

async function start(pool: pg.Pool, principalId: string, inspect?: Inspector) {
  // The owned HTTP listener supplies its real origin after a separate ephemeral port reservation.
  const socket = createSocketServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) =>
    socket.close((error) => (error ? reject(error) : resolve())),
  );
  const origin = `http://127.0.0.1:${port}`;
  const repository = new ReviewRepository(pool);
  const server = createHttpServer({
    reviewTables: new ReviewTables({ store: new ReviewTableRepository(pool) }),
    tasks: new Tasks({ store: new TaskRepository(pool) }),
    workbench: new Workbench({
      store: new WorkbenchRepository(pool),
      newId: randomUUID,
      now: () => new Date(),
      sha256,
    }),
    reviews: new Reviews({ store: repository }),
    ...(inspect
      ? {
          proposalSourceBindings: new ProposalSourceBindings({
            store: repository,
            inspect,
            sha256,
          }),
        }
      : {}),
    ingestions: new IngestionRepository(pool),
    extractionFidelity: new ExtractionFidelity({ store: new ExtractionFidelityRepository(pool) }),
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
    authentication: new Authentication({
      repository: new IdentityRepository(pool),
      localDevelopmentPrincipalId: principalId,
    }),
    authenticationMode: 'local-development',
    publicOrigin: origin,
    secureCookies: false,
    allowedOrigins: new Set([origin]),
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  let cookie = '';
  const request = (path: string, method = 'GET', authenticated = true) =>
    fetch(origin + path, {
      method,
      headers: { Origin: origin, ...(authenticated && cookie ? { Cookie: cookie } : {}) },
      signal: AbortSignal.timeout(10_000),
    });
  const login = await request('/api/auth/login', 'POST');
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  return {
    request,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    },
  };
}

test(
  'HTTP proposal binding reads reauthorize full lineage, refuse stale state and never mutate review history',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the owned disposable PostgreSQL controller');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_binding_http_${randomUUID().replaceAll('-', '')}`;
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
      const repo = new ReviewRepository(application);
      const workbench = new WorkbenchRepository(application);
      const fixture = async (docx = false) => {
        const f = await createModelReviewFixture(owner!, application!);
        let source = f.sources[0],
          review = f.review;
        if (docx) {
          const bytes = new Uint8Array(
            readFileSync(
              new URL(
                '../../../../experiments/document-engines/fixtures/01-plain.docx',
                import.meta.url,
              ),
            ),
          );
          const extracted = await extractDocument(bytes, DOCX_MEDIA_TYPE);
          const createdAt = new Date().toISOString();
          const documentVersion = {
            schemaVersion: 1 as const,
            id: randomUUID(),
            matterId: f.matter.id,
            contentSha256: sha256(bytes),
            byteLength: bytes.length,
            mediaType: DOCX_MEDIA_TYPE,
            createdAt,
          };
          const extractionVersion = {
            schemaVersion: 1 as const,
            id: randomUUID(),
            documentVersionId: documentVersion.id,
            documentContentSha256: documentVersion.contentSha256,
            normalizedText: extracted.normalizedText,
            textSha256: sha256(Buffer.from(extracted.normalizedText)),
            textEncoding: 'utf-8' as const,
            extractorId: extracted.extractorId,
            extractorVersion: extracted.extractorVersion,
            configurationSha256: sha256(
              Buffer.from(
                JSON.stringify({
                  schemaVersion: 1,
                  mediaType: DOCX_MEDIA_TYPE,
                  representation: 'accepted-main-body-text',
                  lineEndings: 'lf',
                }),
              ),
            ),
            createdAt,
          };
          await workbench.storeDocument(f.principal.id, f.matter.id, {
            documentVersion,
            extractionVersion,
            filename: 'Owned binding control.docx',
            warnings: extracted.warnings,
            originalBytes: bytes,
          });
          source = {
            documentVersionId: documentVersion.id,
            extractionVersionId: extractionVersion.id,
            normalizedText: extracted.normalizedText,
            documentVersion,
            extractionVersion,
          };
          ({ review } = await repo.create(f.principal.id, f.matter.id, {
            title: 'Owned binding review',
            documentIds: [source.documentVersionId, f.sources[1].documentVersionId],
          }));
        }
        const span = createSourceSpan(
          {
            id: randomUUID(),
            documentVersion: source.documentVersion,
            extractionVersion: source.extractionVersion,
            startByte: 0,
            endByte: 5,
            createdAt: new Date().toISOString(),
          },
          sha256,
        );
        await workbench.storeEvidence(f.principal.id, f.matter.id, source.documentVersionId, span);
        const found = await repo.addFinding(f.principal.id, f.matter.id, review.id, {
          expectedRevision: 0,
          title: 'Owned binding finding',
          details: 'Owned explanation.',
          spanIds: [span.id],
        });
        assert.ok(found);
        const proposal = await repo.createProposal(f.principal.id, f.matter.id, review.id, {
          operationId: randomUUID(),
          expectedRevision: 1,
          findingId: found.findings[0]!.id,
          spanId: span.id,
          replacementText: 'Replacement',
          rationale: 'Owned binding rationale.',
        });
        assert.ok(proposal);
        const id = proposal.receipt.proposalId;
        return {
          ...f,
          review,
          proposal,
          source,
          path: `/api/matters/${f.matter.id}/reviews/${review.id}/edit-proposals/${id}/versions/1/source-binding`,
        };
      };
      const safeError = async (response: Response, status: number, code: string) => {
        assert.equal(response.status, status);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const text = await response.text();
        assert.ok(
          !/Synthetic contract|Owned binding rationale|Traceback|SELECT|postgresql:|private parser diagnostic/.test(
            text,
          ),
        );
        assert.equal((JSON.parse(text) as { error: { code: string } }).error.code, code);
      };
      await t.test(
        'authorized unsupported inspection is exact-version, no-store and read-only',
        async () => {
          const f = await fixture();
          const api = await start(application!, f.principal.id, () =>
            Promise.reject(new Error('Non-DOCX input must not be parsed')),
          );
          apis.push(api);
          const before = await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id);
          const outbox = await owner!.query<{ count: string }>(
            'SELECT count(*) FROM workbench.outbox',
          );
          const response = await api.request(f.path);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const result = parseContract('proposal-source-binding-response', await response.json());
          assert.equal(result.inspection.status, 'unsupported');
          if (result.inspection.status === 'unsupported')
            assert.equal(result.inspection.reason, 'non_docx');
          assert.equal(result.inspection.proposalVersionId, f.proposal.workspace.versions[0]!.id);
          assert.deepEqual(
            await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id),
            before,
          );
          assert.deepEqual(
            await owner!
              .query<{ count: string }>('SELECT count(*) FROM workbench.outbox')
              .then((value) => value.rows),
            outbox.rows,
          );
          for (const suffix of ['?extra=1', '/'])
            await safeError(await api.request(f.path + suffix), 404, 'NOT_FOUND');
          for (const version of ['0', '01', '501', '1.0'])
            await safeError(
              await api.request(f.path.replace('/versions/1/', `/versions/${version}/`)),
              404,
              'NOT_FOUND',
            );
          await safeError(await api.request(f.path, 'POST'), 404, 'NOT_FOUND');
          await safeError(await api.request(f.path, 'GET', false), 401, 'UNAUTHENTICATED');
          const foreign = await fixture();
          await safeError(await api.request(foreign.path), 404, 'NOT_FOUND');
          const revised = await repo.reviseProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.proposal.receipt.proposalId,
            {
              operationId: randomUUID(),
              expectedRevision: 2,
              expectedContentVersion: 1,
              replacementText: 'Newer replacement',
              rationale: 'New version.',
            },
          );
          assert.ok(revised);
          await safeError(await api.request(f.path), 409, 'PROPOSAL_VERSION_CONFLICT');
          await safeError(
            await api.request(
              f.path.replace(f.proposal.receipt.proposalId, foreign.proposal.receipt.proposalId),
            ),
            404,
            'NOT_FOUND',
          );
        },
      );
      await t.test(
        'actual DOCX inspector resolves an exact proposal through the authenticated API without writes',
        async () => {
          const f = await fixture(true);
          const api = await start(application!, f.principal.id, inspectProposalDocument);
          apis.push(api);
          const before = await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id);
          const original = await workbench.getOriginalBytes(
            f.principal.id,
            f.matter.id,
            f.source.documentVersionId,
          );
          assert.ok(original);
          const response = await api.request(f.path);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const { inspection } = parseContract(
            'proposal-source-binding-response',
            await response.json(),
          );
          assert.equal(inspection.status, 'resolved');
          assert.equal(inspection.sourceSpan.documentVersionId, f.source.documentVersionId);
          assert.equal(inspection.sourceSpan.extractionVersionId, f.source.extractionVersionId);
          assert.equal(inspection.sourceSpan.startByte, 0);
          assert.equal(inspection.sourceSpan.endByte, 5);
          assert.equal(inspection.proposalContentVersion, 1);
          if (inspection.status === 'resolved') {
            assert.equal(inspection.target.partUri, '/word/document.xml');
            assert.deepEqual(
              inspection.target.path.map((step) => step.localName),
              ['document', 'body', 'p'],
            );
            assert.equal(inspection.target.path[2]!.sameNameIndex, 1);
            assert.equal(inspection.target.startByte, 0);
            assert.equal(inspection.target.endByte, 5);
            assert.match(inspection.target.nodeSha256, /^[a-f0-9]{64}$/);
          }
          assert.deepEqual(
            await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id),
            before,
          );
          assert.equal(
            sha256(
              (await workbench.getOriginalBytes(
                f.principal.id,
                f.matter.id,
                f.source.documentVersionId,
              ))!,
            ),
            sha256(original),
          );
        },
      );
      await t.test('unconfigured inspection returns a fixed unavailable response', async () => {
        const f = await fixture();
        const api = await start(application!, f.principal.id);
        apis.push(api);
        await safeError(await api.request(f.path), 503, 'SOURCE_BINDING_UNAVAILABLE');
      });
      await t.test(
        'revoking an uncited input while parsing prevents even failure disclosure',
        async () => {
          const f = await fixture(true);
          let began!: () => void;
          const started = new Promise<void>((resolve) => {
            began = resolve;
          });
          let reject!: (reason: Error) => void;
          const pending = new Promise<ProposalBindingProjectionResult>((_resolve, failure) => {
            reject = failure;
          });
          const api = await start(application!, f.principal.id, async () => {
            began();
            return pending;
          });
          apis.push(api);
          const response = api.request(f.path);
          await started;
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, f.principal.id],
          );
          reject(new Error('private parser diagnostic'));
          await safeError(await response, 404, 'NOT_FOUND');
          await safeError(await api.request(f.path), 404, 'NOT_FOUND');
        },
      );
      await t.test(
        'a concurrent proposal revision during parsing produces a neutral conflict',
        async () => {
          const f = await fixture(true);
          let began!: () => void;
          const started = new Promise<void>((resolve) => {
            began = resolve;
          });
          let reject!: (reason: Error) => void;
          const pending = new Promise<ProposalBindingProjectionResult>((_resolve, failure) => {
            reject = failure;
          });
          const api = await start(application!, f.principal.id, async () => {
            began();
            return pending;
          });
          apis.push(api);
          const response = api.request(f.path);
          await started;
          assert.ok(
            await repo.reviseProposal(
              f.principal.id,
              f.matter.id,
              f.review.id,
              f.proposal.receipt.proposalId,
              {
                operationId: randomUUID(),
                expectedRevision: 2,
                expectedContentVersion: 1,
                replacementText: 'Concurrent change',
                rationale: 'Owned concurrent revision.',
              },
            ),
          );
          reject(new Error('private parser diagnostic'));
          await safeError(await response, 409, 'PROPOSAL_VERSION_CONFLICT');
        },
      );
    } finally {
      await Promise.all(apis.map((api) => api.close()));
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
    }
  },
);
