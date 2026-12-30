import { ReviewTables } from '../application/review-tables.js';
import { FirmCriteria } from '../application/firm-criteria.js';
import { FirmCriteriaRepository } from '../infrastructure/postgres/firm-criteria-repository.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { Tasks } from '../application/tasks.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
/** Owned HTTP composition for candidate preparation and comparison integration tests. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createSocketServer } from 'node:net';
import type pg from 'pg';
import { Workbench } from '../application/workbench.js';
import { Reviews } from '../application/reviews.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Assessments } from '../application/assessments.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { DocumentCandidates } from '../application/candidates.js';
import { CandidateComparisons } from '../application/candidate-comparisons.js';
import type { CandidateProfile } from '../application/candidateports.js';
import type { CandidateComparisonExtraction } from '../modules/candidate-comparisons/index.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/index.js';
import { CandidateRepository } from '../infrastructure/postgres/candidate-repository.js';
import { CandidateComparisonRepository } from '../infrastructure/postgres/candidate-comparison-repository.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import { extractCandidateComparisonDocument } from '../infrastructure/documents/candidate-comparison.js';
import { createHttpServer } from '../transport/http.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export async function startCandidateHttp(
  pool: pg.Pool,
  principalId: string,
  profile?: CandidateProfile,
  extract: (
    bytes: Uint8Array,
    sha256: string,
    byteLength: number,
  ) => Promise<CandidateComparisonExtraction> = extractCandidateComparisonDocument,
) {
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
    firmCriteria: new FirmCriteria({ store: new FirmCriteriaRepository(pool) }),
    tasks: new Tasks({ store: new TaskRepository(pool) }),
    workbench: new Workbench({
      store: new WorkbenchRepository(pool),
      newId: randomUUID,
      now: () => new Date(),
      sha256,
    }),
    reviews: new Reviews({ store: repository }),
    candidateComparisons: new CandidateComparisons({
      store: new CandidateComparisonRepository(pool),
      extract,
      sha256,
    }),
    candidates: new DocumentCandidates({
      store: new CandidateRepository(pool),
      ...(profile ? { profile } : {}),
    }),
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
  const request = (
    path: string,
    method = 'GET',
    authenticated = true,
    body?: unknown,
    overrideOrigin?: string,
  ) =>
    fetch(origin + path, {
      method,
      headers: {
        Origin: overrideOrigin ?? origin,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(authenticated && cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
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
export const candidateHttpProfile: CandidateProfile = {
  id: 'owned-http-store-fixture',
  configurationSha256: 'a'.repeat(64),
  candidateBundleDirectory: '/synthetic/not-executed/candidate',
  candidateManifestSha256: 'b'.repeat(64),
  readonlyBundleDirectory: '/synthetic/not-executed/readonly',
  readonlyManifestSha256: 'c'.repeat(64),
  validatorSourceSha256: 'd'.repeat(64),
};
