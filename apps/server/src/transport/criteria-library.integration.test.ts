import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import pg from 'pg';
import {
  parseContract,
  type CreateReviewCriteriaInput,
  type LibraryCriteriaList,
} from '@open-legal-workbench/contracts';
import { Assessments } from '../application/assessments.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { ModelReviews } from '../application/model-reviews.js';
import { ReviewTables } from '../application/review-tables.js';
import { Reviews } from '../application/reviews.js';
import { Tasks } from '../application/tasks.js';
import { Workbench } from '../application/workbench.js';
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
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import {
  reviewCriteriaVersionDigest,
  validateReviewCriteriaVersion,
} from '../modules/review-tables/index.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import { createHttpServer } from './http.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const applicationName = 'owned-criteria-library-http';
const criteriaInput = (
  title: string,
  sourceDocumentIds: string[] = [],
): CreateReviewCriteriaInput => ({
  setId: randomUUID(),
  operationId: randomUUID(),
  title,
  instructions: 'Owned synthetic instructions. Inspect the exact selected source. Éire 😀',
  provenance: 'Original synthetic questions, authored only for this isolated regression.',
  sourceDocumentIds,
  criteria: [{ id: randomUUID(), question: 'Is notice specified?', answerType: 'boolean' }],
});

async function start(pool: pg.Pool, principalId: string) {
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
    ingestions: new IngestionRepository(pool),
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
  const request = (path: string, authenticated = true) =>
    fetch(origin + path, {
      headers: { Origin: origin, ...(authenticated && cookie ? { Cookie: cookie } : {}) },
      signal: AbortSignal.timeout(10_000),
    });
  const login = async () => {
    const response = await fetch(`${origin}/api/auth/login`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(response.status, 200);
    cookie = response.headers.get('set-cookie')!.split(';')[0]!;
  };
  const close = () =>
    new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  return { request, login, close };
}

test(
  'HTTP Library discovers exact existing criteria with complete current source authority',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the isolated PostgreSQL controller; no default DB is allowed');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_library_${randomUUID().replaceAll('-', '')}`;
    const address = new URL(connectionString);
    let owner: pg.Pool | undefined;
    let app: pg.Pool | undefined;
    let api: Awaited<ReturnType<typeof start>> | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      const applicationAddress = new URL(address);
      applicationAddress.username = 'legal_workbench_app';
      app = new pg.Pool({
        connectionString: applicationAddress.toString(),
        application_name: applicationName,
        max: 8,
      });
      const fixture = await createModelReviewFixture(owner, app);
      const foreign = await createModelReviewFixture(owner, app);
      const viewer = await new IdentityRepository(owner).provisionPrincipal(
        { id: randomUUID(), firmId: fixture.principal.firmId, displayName: 'Owned Library viewer' },
        'Owned Library discovery fixture',
      );
      const matter = fixture.matter.id;
      const workbench = new WorkbenchRepository(app);
      const second = await workbench.createMatter(fixture.principal.id, {
        id: randomUUID(),
        reference: `LIBRARY-SECOND-${randomUUID()}`,
        title: 'Owned second Library matter',
        jurisdiction: 'england-wales',
      });
      const hidden = await workbench.createMatter(fixture.principal.id, {
        id: randomUUID(),
        reference: `LIBRARY-HIDDEN-${randomUUID()}`,
        title: 'Forbidden same-firm matter title',
        jurisdiction: 'ireland',
      });
      for (const id of [matter, second.id])
        await owner.query(
          'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
          [id, viewer.id, fixture.principal.firmId],
        );
      for (const source of fixture.sources)
        await owner.query(
          'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
          [source.documentVersionId, matter, viewer.id, fixture.principal.firmId],
        );
      const tables = new ReviewTableRepository(app);
      const createCriteria = async (
        title: string,
        sourceIds: string[] = [],
        matterId = matter,
        actor = fixture.principal.id,
      ) => {
        const result = await tables.createCriteria(
          actor,
          matterId,
          criteriaInput(title, sourceIds),
        );
        assert.ok(result);
        return result.criteria;
      };
      const restricted = await createCriteria(
        'Owned two-source questions',
        fixture.sources.map((source) => source.documentVersionId),
      );
      const independent = await createCriteria('Owned source-free questions');
      const other = await createCriteria('Owned questions in second matter', [], second.id);
      const inaccessible = await createCriteria('Forbidden same-firm questions', [], hidden.id);
      const foreignCriteria = await createCriteria(
        'Forbidden foreign-firm questions',
        [],
        foreign.matter.id,
        foreign.principal.id,
      );
      api = await start(app, viewer.id);
      await api.login();
      const list = async (): Promise<LibraryCriteriaList> => {
        const response = await api!.request('/api/library/criteria');
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        return parseContract('library-criteria-list', await response.json());
      };
      const detail = async (id: string) => {
        const response = await api!.request(`/api/library/criteria/${id}`);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        return parseContract('library-criteria-response', await response.json());
      };
      const unavailable = async (id: string) => {
        const response = await api!.request(`/api/library/criteria/${id}`);
        assert.equal(response.status, 404);
        const body = await response.text();
        assert.ok(!body.includes(id));
        assert.ok(!/Forbidden|synthetic instructions|workbench\.|SELECT\s|postgresql:/i.test(body));
        return body;
      };
      const changeSourceAuthority = async (active: boolean) => {
        await owner!.query(
          'UPDATE workbench.document_access SET active=$1 WHERE principal_id=$2 AND document_version_id=$3',
          [active, viewer.id, fixture.sources[1].documentVersionId],
        );
      };

      await t.test(
        'authentication, firm boundaries and inaccessible titles apply to global discovery',
        async () => {
          assert.equal((await api!.request('/api/library/criteria', false)).status, 401);
          assert.equal(
            (await api!.request(`/api/library/criteria/${restricted.set.id}`, false)).status,
            401,
          );
          const found = await list();
          assert.equal(found.scope, 'current-principal-authorized');
          assert.equal(found.limit, 100);
          assert.equal(found.hasMore, false);
          assert.ok(Number.isFinite(Date.parse(found.observedAt)));
          assert.deepEqual(
            found.items.map((item) => item.criteriaSetId).sort(),
            [restricted.set.id, independent.set.id, other.set.id].sort(),
          );
          assert.ok(!JSON.stringify(found).includes('Forbidden'));
          const missing = await unavailable(randomUUID());
          assert.equal(await unavailable(inaccessible.set.id), missing);
          assert.equal(await unavailable(foreignCriteria.set.id), missing);
          assert.equal((await api!.request('/api/library/criteria/not-an-id')).status, 404);
        },
      );

      await t.test(
        'latest discovery and complete exact history share the existing saved criteria identity',
        async () => {
          const first = restricted.versions[0]!;
          const revised = await tables.reviseCriteria(
            fixture.principal.id,
            matter,
            restricted.set.id,
            {
              operationId: randomUUID(),
              expectedVersion: 1,
              title: 'Owned revised questions Éire 😀',
              instructions: 'Second exact authored instructions.\nNo source dependency is removed.',
              provenance: 'Owned second version',
              criteria: [
                ...first.criteria,
                { id: randomUUID(), question: 'What is the notice date?', answerType: 'date' },
              ],
            },
          );
          assert.ok(revised);
          const current = revised.criteria.versions[1]!;
          const item = (await list()).items.find(
            (candidate) => candidate.criteriaSetId === restricted.set.id,
          );
          assert.deepEqual(item, {
            matterId: matter,
            matterTitle: fixture.matter.title,
            criteriaSetId: restricted.set.id,
            title: current.title,
            version: 2,
            sha256: current.sha256,
            questionCount: 2,
            sourceCount: 2,
            updatedAt: current.createdAt,
          });
          const read = await detail(restricted.set.id);
          assert.equal(read.matterId, matter);
          assert.equal(read.matterTitle, fixture.matter.title);
          assert.deepEqual(read.criteria, revised.criteria);
          assert.deepEqual(read.criteria.versions[0], first);
          assert.deepEqual(read.criteria.versions[1]!.sourceDocuments, first.sourceDocuments);
          assert.deepEqual(
            (await detail(restricted.set.id.toUpperCase())).criteria,
            revised.criteria,
          );
        },
      );

      await t.test(
        'GET discovery and inspection append no resources, operation receipts or outbox events',
        async () => {
          const snapshot = async () => {
            const names = [
              'review_criteria_sets',
              'review_criteria_sources',
              'review_criteria_versions',
              'review_table_operations',
              'outbox',
            ];
            return Promise.all(
              names.map(
                async (name) =>
                  (
                    await owner!.query<{ rows: unknown }>(
                      `SELECT jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text) AS rows FROM workbench.${name} t`,
                    )
                  ).rows[0]!.rows,
              ),
            );
          };
          const before = await snapshot();
          await list();
          await detail(restricted.set.id);
          await detail(independent.set.id);
          await unavailable(inaccessible.set.id);
          assert.deepEqual(await snapshot(), before);
          assert.equal(
            (await app!.query<{ current_user: string }>('SELECT current_user')).rows[0]
              ?.current_user,
            'legal_workbench_app',
          );
          await assert.rejects(app!.query('UPDATE workbench.document_access SET active=false'), {
            code: '42501',
          });
        },
      );

      await t.test(
        'a self-consistent latest-version digest cannot replace the fixed contributing source manifest',
        async () => {
          const saved = (await detail(restricted.set.id)).criteria.versions.at(-1)!;
          const forged = { ...saved, sourceDocuments: [] };
          const digest = (text: string) => sha256(Buffer.from(text));
          forged.sha256 = reviewCriteriaVersionDigest(forged, digest);
          assert.notEqual(forged.sha256, saved.sha256);
          assert.deepEqual(validateReviewCriteriaVersion(forged, digest), forged);
          const writeOwnedCorruption = async (metadata: typeof saved) => {
            const client = await owner!.connect();
            try {
              await client.query('BEGIN');
              // Owner-only fault injection in this disposable database deliberately bypasses
              // immutable-row triggers. The application role cannot perform this operation.
              await client.query("SET LOCAL session_replication_role='replica'");
              await client.query(
                'UPDATE workbench.review_criteria_versions SET metadata=$1::jsonb,digest=$2 WHERE criteria_set_id=$3 AND version=$4',
                [JSON.stringify(metadata), metadata.sha256, restricted.set.id, saved.version],
              );
              await client.query('COMMIT');
            } catch (error) {
              await client.query('ROLLBACK');
              throw error;
            } finally {
              client.release();
            }
          };
          try {
            await writeOwnedCorruption(forged);
            const response = await api!.request('/api/library/criteria');
            assert.equal(response.status, 500);
            assert.deepEqual(await response.json(), {
              error: { code: 'INTERNAL_ERROR', message: 'The operation could not be completed.' },
            });
            await assert.rejects(
              tables.listLibraryCriteria(viewer.id),
              /Invalid persisted Library criteria identity or source manifest/,
            );
          } finally {
            await writeOwnedCorruption(saved);
          }
          assert.equal(
            (await list()).items.find((item) => item.criteriaSetId === restricted.set.id)?.sha256,
            saved.sha256,
          );
          assert.deepEqual((await detail(restricted.set.id)).criteria.versions.at(-1), saved);
        },
      );

      await t.test(
        'an uncited contributing source revokes the entire history while unrelated criteria remain readable',
        async () => {
          await changeSourceAuthority(false);
          const found = await list();
          assert.deepEqual(
            found.items.map((item) => item.criteriaSetId).sort(),
            [independent.set.id, other.set.id].sort(),
          );
          assert.ok(!JSON.stringify(found).includes('Owned revised questions'));
          await unavailable(restricted.set.id);
          assert.deepEqual((await detail(independent.set.id)).criteria, independent);
          await changeSourceAuthority(true);
          assert.equal((await detail(restricted.set.id)).criteria.versions.length, 2);
        },
      );

      await t.test('source-free criteria still require current matter membership', async () => {
        await owner!.query(
          'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
          [second.id, viewer.id],
        );
        await unavailable(other.set.id);
        assert.ok(!(await list()).items.some((item) => item.matterId === second.id));
        await owner!.query(
          'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
          [second.id, viewer.id],
        );
        assert.deepEqual((await detail(other.set.id)).criteria, other);
      });

      await t.test(
        'principal and firm deactivation invalidate discovery and exact inspection until fresh sign-in',
        async () => {
          const identities = new IdentityRepository(owner!);
          for (const scope of ['principal', 'firm'] as const) {
            const change = (active: boolean) =>
              scope === 'principal'
                ? identities.setPrincipalActive(viewer.id, active, 'Owned Library regression')
                : identities.setFirmActive(
                    fixture.principal.firmId,
                    active,
                    'Owned Library regression',
                  );
            await change(false);
            assert.equal((await api!.request('/api/library/criteria')).status, 401);
            assert.equal(
              (await api!.request(`/api/library/criteria/${independent.set.id}`)).status,
              401,
            );
            assert.equal(await tables.listLibraryCriteria(viewer.id), null);
            assert.equal(await tables.getLibraryCriteria(viewer.id, independent.set.id), null);
            await change(true);
            assert.equal((await api!.request('/api/library/criteria')).status, 401);
            await api!.login();
            assert.deepEqual((await detail(independent.set.id)).criteria, independent);
          }
        },
      );

      await t.test(
        'concurrent source revocation cannot disclose a stale list or exact history',
        async () => {
          const blocker = await owner!.connect();
          let pending: Promise<Response>[] = [];
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
              [viewer.id, fixture.sources[1].documentVersionId],
            );
            pending = [
              api!.request('/api/library/criteria'),
              api!.request(`/api/library/criteria/${restricted.set.id}`),
            ];
            const deadline = Date.now() + 5_000;
            for (;;) {
              const waiting = await owner!.query<{ count: number }>(
                "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=$1 AND application_name=$2 AND wait_event_type='Lock'",
                [databaseName, applicationName],
              );
              if (waiting.rows[0]!.count >= 2) break;
              assert.ok(
                Date.now() < deadline,
                'Both reads must reach actual policy locks before revocation commits',
              );
              await delay(10);
            }
            await blocker.query('COMMIT');
            const [listed, inspected] = await Promise.all(pending);
            for (const response of [listed!, inspected!]) {
              assert.equal(response.status, 503);
              const text = await response.text();
              assert.ok(
                !/Owned revised|synthetic instructions|Forbidden|workbench\.|40001|SELECT\s/i.test(
                  text,
                ),
              );
              const body: unknown = JSON.parse(text);
              assert.deepEqual(body, {
                error: {
                  code: 'UNAVAILABLE',
                  message:
                    'The Library is temporarily unavailable. Refresh to check current access.',
                },
              });
            }
            const found = await list();
            assert.ok(!found.items.some((item) => item.criteriaSetId === restricted.set.id));
            assert.equal(found.hasMore, false);
            await unavailable(restricted.set.id);
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled(pending);
            await changeSourceAuthority(true);
          }
        },
      );

      await t.test(
        'more than 100 newer unauthorized sets cannot consume the visible limit or affect hasMore',
        async () => {
          for (let index = 0; index < 102; index++)
            await createCriteria(`Forbidden source-derived decoy ${index}`, [
              fixture.sources[1].documentVersionId,
            ]);
          await changeSourceAuthority(false);
          const found = await list();
          assert.deepEqual(
            found.items.map((item) => item.criteriaSetId).sort(),
            [independent.set.id, other.set.id].sort(),
          );
          assert.equal(found.hasMore, false);
          assert.ok(!JSON.stringify(found).includes('Forbidden'));
        },
      );

      await t.test(
        'the 100-item cap and hasMore count only authorized criteria and exact links remain readable beyond the page',
        async () => {
          for (let index = 0; index < 101; index++)
            await createCriteria(`Owned visible criteria ${index}`);
          const first = await list();
          const repeated = await list();
          assert.equal(first.items.length, 100);
          assert.equal(first.hasMore, true);
          assert.deepEqual(first.items, repeated.items);
          assert.ok(first.items.every((item) => item.title.startsWith('Owned visible criteria')));
          assert.ok(!first.items.some((item) => item.criteriaSetId === independent.set.id));
          assert.deepEqual((await detail(independent.set.id)).criteria, independent);
          await unavailable(restricted.set.id);
        },
      );
    } finally {
      await api?.close();
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
