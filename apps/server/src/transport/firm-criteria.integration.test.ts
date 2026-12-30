import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import pg from 'pg';
import { parseContract, type PublishFirmCriteriaInput } from '@open-legal-workbench/contracts';
import { FirmCriteria } from '../application/firm-criteria.js';
import { FirmCriteriaConflict } from '../application/firm-criteriaports.js';
import { FirmCriteriaRepository } from '../infrastructure/postgres/firm-criteria-repository.js';
import { LibraryPublisherRepository } from '../infrastructure/postgres/library-publisher-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import {
  assertNoPrivilegeDrift,
  prepareApplicationRole,
} from '../infrastructure/postgres/application-role.js';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { startCandidateHttp } from '../test-support/candidate-http.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
test(
  'governed firm publication and exact matter adoption preserve authority, history and local state',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_firm_criteria_${randomUUID().replaceAll('-', '')}`;
    let created = false;
    let owner: pg.Pool | undefined, app: pg.Pool | undefined;
    const apis: Awaited<ReturnType<typeof startCandidateHttp>>[] = [];
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      const ownerAddress = address.toString();
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({
        connectionString: address.toString(),
        application_name: 'owned-firm-criteria-test',
        max: 8,
      });
      const fixture = await createModelReviewFixture(owner, app);
      const foreign = await createModelReviewFixture(owner, app);
      const publisher = new LibraryPublisherRepository(owner);
      const store = new FirmCriteriaRepository(app);
      const service = new FirmCriteria({ store });
      const tables = new ReviewTableRepository(app);
      const workbench = new WorkbenchRepository(app);
      const actor = fixture.principal.id,
        firm = fixture.principal.firmId,
        matter = fixture.matter.id;
      const second = await workbench.createMatter(actor, {
        id: randomUUID(),
        reference: `LIBRARY-${randomUUID()}`,
        title: 'Owned second adoption matter',
        jurisdiction: 'england-wales',
      });
      const api = await startCandidateHttp(app, actor);
      apis.push(api);
      const input: PublishFirmCriteriaInput = {
        itemId: randomUUID(),
        operationId: randomUUID(),
        title: 'Owned firm notice criteria',
        instructions: 'Original synthetic instructions. Éire 😀\r\nExact text.',
        provenance: 'Original synthetic firm criteria, no matter source material',
        permissionStatement:
          'I attest that this original synthetic material may be shared within this firm.',
        authorshipAttested: true,
        criteria: [{ id: randomUUID(), question: 'Is notice stated?', answerType: 'boolean' }],
      };
      const mutation = async (path: string, body: unknown) => {
        const r = await api.request(path, 'POST', true, body);
        assert.equal(r.status, 200, await r.clone().text());
        return parseContract('firm-criteria-mutation', await r.json());
      };
      await t.test(
        'ordinary firm membership and login cannot grant publishing authority',
        async () => {
          assert.equal((await api.request('/api/library/firm-criteria', 'GET', false)).status, 401);
          assert.equal(
            (await api.request('/api/library/firm-criteria', 'POST', true, input)).status,
            404,
          );
          assert.equal(await store.publish(actor, input), null);
          assert.equal((await service.list(actor)).canPublish, false);
          await assert.rejects(
            app!.query(
              'INSERT INTO workbench.criteria_library_publishers(principal_id,firm_id,active,revision) VALUES($1,$2,true,1)',
              [actor, firm],
            ),
            { code: '42501' },
          );
          await assert.rejects(
            app!.query('SELECT * FROM workbench.criteria_library_publisher_audit'),
            { code: '42501' },
          );
        },
      );
      await t.test(
        'native publisher status is scoped, bounded and never invents a grant',
        async () => {
          assert.deepEqual(
            await publisher.inspectPublisher(
              { firmId: firm, principalId: actor },
              'Owned status observer',
            ),
            { revision: 0, active: false },
          );
          await assert.rejects(
            publisher.inspectPublisher(
              { firmId: foreign.principal.firmId, principalId: actor },
              'Owned status observer',
            ),
          );
          await owner!.query('UPDATE workbench.principals SET active=false WHERE id=$1', [
            foreign.principal.id,
          ]);
          try {
            await assert.rejects(
              publisher.inspectPublisher(
                { firmId: foreign.principal.firmId, principalId: foreign.principal.id },
                'Owned status observer',
              ),
            );
          } finally {
            await owner!.query('UPDATE workbench.principals SET active=true WHERE id=$1', [
              foreign.principal.id,
            ]);
          }
          const directory = await mkdtemp('/tmp/legal-library-status-');
          const path = join(directory, 'status.json');
          try {
            await writeFile(
              path,
              JSON.stringify({
                operator: 'Owned status observer',
                firmId: firm,
                principalId: actor,
              }),
              { mode: 0o600, flag: 'wx' },
            );
            const output = await promisify(execFile)(
              process.execPath,
              [
                fileURLToPath(new URL('../commands/identity.js', import.meta.url)),
                'library-publisher-status',
                path,
              ],
              {
                env: { PATH: process.env.PATH, LEGAL_ADMIN_DATABASE_URL: ownerAddress },
                timeout: 5_000,
              },
            );
            assert.equal(output.stderr, '');
            assert.deepEqual(JSON.parse(output.stdout), { revision: 0, active: false });
            await writeFile(
              path,
              JSON.stringify({
                operator: 'Owned status observer',
                firmId: firm,
                principalId: actor,
                unexpected: 'PRIVATE-UNEXPECTED-MARKER',
              }),
              { mode: 0o600 },
            );
            await assert.rejects(
              promisify(execFile)(
                process.execPath,
                [
                  fileURLToPath(new URL('../commands/identity.js', import.meta.url)),
                  'library-publisher-status',
                  path,
                ],
                {
                  env: { PATH: process.env.PATH, LEGAL_ADMIN_DATABASE_URL: ownerAddress },
                  timeout: 5_000,
                },
              ),
              (error: unknown) => {
                const result = error as Error & { stdout: string; stderr: string; code: number };
                assert.equal(result.code, 1);
                assert.equal(result.stdout, '');
                assert.ok(!result.stderr.includes('PRIVATE-UNEXPECTED-MARKER'));
                return true;
              },
            );
          } finally {
            await rm(directory, { recursive: true, force: true });
          }
        },
      );
      await t.test(
        'explicit native policy is revision-bound, audited and read-only to the application',
        async () => {
          assert.deepEqual(
            await publisher.setPublisher(
              { firmId: firm, principalId: actor, active: true, expectedRevision: 0 },
              'Owned synthetic operator',
            ),
            { revision: 1, active: true },
          );
          await assert.rejects(
            publisher.setPublisher(
              { firmId: firm, principalId: actor, active: false, expectedRevision: 0 },
              'Owned synthetic operator',
            ),
            FirmCriteriaConflict,
          );
          assert.equal((await service.list(actor)).canPublish, true);
          assert.equal(
            (
              await owner!.query<{ count: number }>(
                'SELECT count(*)::integer AS count FROM workbench.criteria_library_publisher_audit',
              )
            ).rows[0]!.count,
            1,
          );
          await assertNoPrivilegeDrift(app!);
        },
      );
      let published: Awaited<ReturnType<typeof mutation>>;
      await t.test(
        'first publication and concurrent exact replay commit one version, receipt and outbox',
        async () => {
          const results = await Promise.all([
            mutation('/api/library/firm-criteria', input),
            mutation('/api/library/firm-criteria', input),
          ]);
          published = results[0]!;
          assert.equal(results.filter((r) => r.replay).length, 1);
          assert.deepEqual(results[0].receipt, results[1].receipt);
          assert.equal(published.firmCriteria.versions.length, 1);
          assert.equal(published.firmCriteria.history.length, 1);
          assert.deepEqual(published.firmCriteria.versions[0]!.sourceDocuments, []);
          assert.equal(
            (
              await owner!.query<{ count: number }>(
                'SELECT count(*)::integer AS count FROM workbench.firm_criteria_operations',
              )
            ).rows[0]!.count,
            1,
          );
          assert.equal(
            (
              await api.request('/api/library/firm-criteria', 'POST', true, {
                ...input,
                title: 'Changed replay',
              })
            ).status,
            409,
          );
          for (const forged of [
            {
              ...input,
              operationId: randomUUID(),
              sourceDocumentIds: [fixture.sources[0].documentVersionId],
            },
            { ...input, operationId: randomUUID(), authorshipAttested: false },
          ])
            assert.equal(
              (await api.request('/api/library/firm-criteria', 'POST', true, forged)).status,
              400,
            );
        },
      );
      const adoptions: Awaited<ReturnType<FirmCriteria['adopt']>>[] = [];
      await t.test(
        'exact adoption creates two independent local snapshots and immutable typed origins',
        async () => {
          for (const target of [matter, second.id]) {
            const body = {
              setId: randomUUID(),
              operationId: randomUUID(),
              itemId: input.itemId,
              version: 1,
              sha256: published!.receipt.sha256,
            };
            const r = await api.request(
              `/api/matters/${target}/criteria-adoptions`,
              'POST',
              true,
              body,
            );
            assert.equal(r.status, 200, await r.clone().text());
            const adopted = parseContract('firm-criteria-adoption-mutation', await r.json());
            adoptions.push(adopted);
            assert.notEqual(adopted.origin.criteriaSha256, adopted.origin.itemSha256);
            assert.deepEqual(
              adopted.criteria.versions[0]!.criteria,
              published!.firmCriteria.versions[0]!.criteria,
            );
            assert.equal(adopted.origin.criteriaSha256, adopted.criteria.versions[0]!.sha256);
            const replay = await service.adopt(actor, target, body);
            assert.equal(replay.replay, true);
            assert.deepEqual(replay.origin, adopted.origin);
            assert.deepEqual(
              (await service.adoptionOrigin(actor, target, body.setId)).origin,
              adopted.origin,
            );
          }
          assert.notEqual(adoptions[0]!.criteria.set.id, adoptions[1]!.criteria.set.id);
          const local = adoptions[0]!;
          const table = await tables.createTable(actor, matter, {
            tableId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned adopted table',
            criteriaSetId: local.criteria.set.id,
            criteriaVersion: 1,
            documentIds: [fixture.sources[0].documentVersionId],
          });
          assert.ok(table);
          assert.equal(table.table.table.criteriaSha256, local.origin.criteriaSha256);
        },
      );
      await t.test(
        'publication v2 and withdrawal preserve v1 copies while refusing new v1 adoption and replay',
        async () => {
          const v2 = await mutation(`/api/library/firm-criteria/${input.itemId}/versions`, {
            operationId: randomUUID(),
            expectedRevision: 1,
            title: 'Owned second firm publication',
            instructions: 'Changed original synthetic instructions',
            provenance: input.provenance,
            permissionStatement: input.permissionStatement,
            authorshipAttested: true,
            criteria: input.criteria,
          });
          assert.equal(v2.firmCriteria.publications[0]!.status, 'published');
          assert.equal(v2.firmCriteria.versions.length, 2);
          const withdrawn = await mutation(`/api/library/firm-criteria/${input.itemId}/withdraw`, {
            operationId: randomUUID(),
            expectedRevision: 2,
            version: 1,
            sha256: published!.receipt.sha256,
            note: 'Superseded for future use; retained copies are not recalled.',
          });
          assert.equal(
            withdrawn.firmCriteria.history[2]!.note,
            'Superseded for future use; retained copies are not recalled.',
          );
          assert.deepEqual(
            (await tables.getCriteria(actor, matter, adoptions[0]!.criteria.set.id))!.versions[0],
            adoptions[0]!.criteria.versions[0],
          );
          assert.equal(
            (
              await api.request(`/api/matters/${matter}/criteria-adoptions`, 'POST', true, {
                setId: randomUUID(),
                operationId: randomUUID(),
                itemId: input.itemId,
                version: 1,
                sha256: published!.receipt.sha256,
              })
            ).status,
            409,
          );
          const old = adoptions[0]!;
          await assert.rejects(
            service.adopt(actor, matter, {
              setId: old.criteria.set.id,
              operationId: old.receipt.operationId,
              itemId: input.itemId,
              version: 1,
              sha256: published!.receipt.sha256,
            }),
            FirmCriteriaConflict,
          );
          assert.deepEqual(
            (await service.adoptionOrigin(actor, matter, old.criteria.set.id)).origin,
            old.origin,
          );
        },
      );
      await t.test(
        'cross-firm publication, adoption and forged origins/digests remain unavailable',
        async () => {
          assert.equal(await store.get(foreign.principal.id, input.itemId), null);
          assert.equal(
            await store.adopt(foreign.principal.id, foreign.matter.id, {
              setId: randomUUID(),
              operationId: randomUUID(),
              itemId: input.itemId,
              version: 2,
              sha256: (await service.get(actor, input.itemId)).firmCriteria.versions[1]!.sha256,
            }),
            null,
          );
          assert.equal(
            (
              await api.request(`/api/matters/${matter}/criteria-adoptions`, 'POST', true, {
                setId: randomUUID(),
                operationId: randomUUID(),
                itemId: input.itemId,
                version: 2,
                sha256: 'f'.repeat(64),
              })
            ).status,
            409,
          );
          assert.equal(
            (
              await api.request(`/api/matters/${matter}/criteria-adoptions`, 'POST', true, {
                setId: randomUUID(),
                operationId: randomUUID(),
                itemId: input.itemId,
                version: 2,
                sha256: 'f'.repeat(64),
                origin: adoptions[0]!.origin,
              })
            ).status,
            400,
          );
        },
      );
      await t.test(
        'adoption rolls back the local snapshot, origin, receipt and event together',
        async () => {
          const current = (await service.get(actor, input.itemId)).firmCriteria.versions[1]!;
          const body = {
            setId: randomUUID(),
            operationId: randomUUID(),
            itemId: input.itemId,
            version: 2,
            sha256: current.sha256,
          };
          await owner!.query(
            "CREATE FUNCTION public.owned_fail_library_adoption() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Owned adoption rollback'; END; $$; CREATE TRIGGER owned_fail_library_adoption BEFORE INSERT ON workbench.outbox FOR EACH ROW WHEN (NEW.event_type='review-table.criteria-adopted') EXECUTE FUNCTION public.owned_fail_library_adoption();",
          );
          try {
            await assert.rejects(service.adopt(actor, matter, body), /Owned adoption rollback/);
          } finally {
            await owner!.query(
              'DROP TRIGGER owned_fail_library_adoption ON workbench.outbox; DROP FUNCTION public.owned_fail_library_adoption();',
            );
          }
          for (const [table, column, value] of [
            ['review_criteria_sets', 'id', body.setId],
            ['review_criteria_versions', 'criteria_set_id', body.setId],
            ['criteria_library_adoptions', 'criteria_set_id', body.setId],
            ['review_table_operations', 'operation_id', body.operationId],
          ] as const)
            assert.equal(
              (
                await owner!.query<{ count: number }>(
                  `SELECT count(*)::integer AS count FROM workbench.${table} WHERE ${column}=$1`,
                  [value],
                )
              ).rows[0]!.count,
              0,
            );
          assert.equal((await service.adopt(actor, matter, body)).replay, false);
        },
      );
      await t.test(
        'matter revocation blocks origin reads and exact adoption replay without recalling the snapshot',
        async () => {
          const current = (await service.get(actor, input.itemId)).firmCriteria.versions[1]!;
          const body = {
            setId: randomUUID(),
            operationId: randomUUID(),
            itemId: input.itemId,
            version: 2,
            sha256: current.sha256,
          };
          const adopted = await service.adopt(actor, matter, body);
          await owner!.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [matter, actor],
          );
          try {
            assert.equal(
              (await api.request(`/api/matters/${matter}/criteria-adoptions`, 'POST', true, body))
                .status,
              404,
            );
            assert.equal(
              (
                await api.request(
                  `/api/matters/${matter}/criteria-sets/${body.setId}/library-origin`,
                )
              ).status,
              404,
            );
            assert.equal(
              (
                await owner!.query<{ count: number }>(
                  'SELECT count(*)::integer AS count FROM workbench.criteria_library_adoptions WHERE criteria_set_id=$1',
                  [body.setId],
                )
              ).rows[0]!.count,
              1,
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
              [matter, actor],
            );
          }
          assert.deepEqual(
            (await service.adoptionOrigin(actor, matter, body.setId)).origin,
            adopted.origin,
          );
        },
      );
      await t.test(
        'schema-valid origin corruption cannot replace authoritative immutable bindings',
        async () => {
          const v = (await service.get(actor, input.itemId)).firmCriteria.versions[1]!;
          const body = {
            setId: randomUUID(),
            operationId: randomUUID(),
            itemId: input.itemId,
            version: 2,
            sha256: v.sha256,
          };
          const adopted = await service.adopt(actor, matter, body);
          const forged = { ...adopted.origin, itemSha256: 'e'.repeat(64) };
          parseContract('firm-criteria-adoption', forged);
          const constraints = await owner!.query<{ name: string; definition: string }>(
            "SELECT conname AS name,pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid='workbench.criteria_library_adoptions'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%itemSha256%'",
          );
          assert.equal(constraints.rows.length, 1);
          const constraint = constraints.rows[0]!;
          assert.match(constraint.name, /^[a-z0-9_]+$/);
          // Deliberate database-owner corruption in the disposable fixture, beyond normal SQL-role
          // authority: temporarily remove only the matching metadata check and bypass immutability.
          await owner!.query(
            `ALTER TABLE workbench.criteria_library_adoptions DROP CONSTRAINT "${constraint.name}"`,
          );
          const write = async (metadata: typeof adopted.origin) => {
            const c = await owner!.connect();
            try {
              await c.query('BEGIN');
              await c.query("SET LOCAL session_replication_role='replica'");
              await c.query(
                'UPDATE workbench.criteria_library_adoptions SET metadata=$1::jsonb WHERE criteria_set_id=$2',
                [JSON.stringify(metadata), body.setId],
              );
              await c.query('COMMIT');
            } catch (error) {
              await c.query('ROLLBACK');
              throw error;
            } finally {
              c.release();
            }
          };
          try {
            await write(forged);
            const response = await api.request(
              `/api/matters/${matter}/criteria-sets/${body.setId}/library-origin`,
            );
            assert.equal(response.status, 500);
            assert.deepEqual(await response.json(), {
              error: { code: 'INTERNAL_ERROR', message: 'The operation could not be completed.' },
            });
            await assert.rejects(
              service.adopt(actor, matter, body),
              /Invalid immutable Library adoption binding/,
            );
          } finally {
            await write(adopted.origin);
            await owner!.query(
              `ALTER TABLE workbench.criteria_library_adoptions ADD CONSTRAINT "${constraint.name}" ${constraint.definition}`,
            );
          }
          assert.deepEqual(
            (await service.adoptionOrigin(actor, matter, body.setId)).origin,
            adopted.origin,
          );
        },
      );
      await t.test(
        'revoked publisher capability denies exact mutation replay but leaves lawful firm reads',
        async () => {
          await publisher.setPublisher(
            { firmId: firm, principalId: actor, active: false, expectedRevision: 1 },
            'Owned revoke',
          );
          assert.equal(
            (await api.request('/api/library/firm-criteria', 'POST', true, input)).status,
            404,
          );
          assert.equal((await service.get(actor, input.itemId)).firmCriteria.canPublish, false);
          const selected = (await service.list(actor)).items.find(
            (item) => item.itemId === input.itemId,
          )!;
          assert.equal(selected.version, 2);
          assert.equal(selected.status, 'published');
          await publisher.setPublisher(
            { firmId: firm, principalId: actor, active: true, expectedRevision: 2 },
            'Owned regrant',
          );
        },
      );
      const waitForLock = async () => {
        const deadline = Date.now() + 5_000;
        for (;;) {
          const r = await owner!.query<{ count: number }>(
            "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=$1 AND application_name='owned-firm-criteria-test' AND wait_event_type='Lock'",
            [databaseName],
          );
          if (r.rows[0]!.count > 0) return;
          assert.ok(
            Date.now() < deadline,
            'Operation must reach actual PostgreSQL policy/resource lock',
          );
          await delay(10);
        }
      };
      await t.test(
        'in-flight publisher revocation wins before commit and no receipt is created',
        async () => {
          const blocker = await owner!.connect();
          const attempt = { ...input, itemId: randomUUID(), operationId: randomUUID() };
          let pending: Promise<Response> | undefined;
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'UPDATE workbench.criteria_library_publishers SET active=false,revision=revision+1 WHERE principal_id=$1',
              [actor],
            );
            pending = api.request('/api/library/firm-criteria', 'POST', true, attempt);
            await waitForLock();
            await blocker.query('COMMIT');
            assert.equal((await pending).status, 404);
            assert.equal(
              (
                await owner!.query<{ count: number }>(
                  'SELECT count(*)::integer AS count FROM workbench.firm_criteria_operations WHERE operation_id=$1',
                  [attempt.operationId],
                )
              ).rows[0]!.count,
              0,
            );
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled(pending ? [pending] : []);
            await publisher.setPublisher(
              { firmId: firm, principalId: actor, active: true, expectedRevision: 4 },
              'Owned restore after race',
            );
          }
        },
      );
      await t.test(
        'competing item revisions accept one publication and reject the stale competitor',
        async () => {
          const current = (await service.get(actor, input.itemId)).firmCriteria;
          const body = {
            operationId: randomUUID(),
            expectedRevision: current.item.revision,
            title: 'Owned competing version',
            instructions: input.instructions,
            provenance: input.provenance,
            permissionStatement: input.permissionStatement,
            authorshipAttested: true,
            criteria: input.criteria,
          };
          const results = await Promise.all([
            api.request(`/api/library/firm-criteria/${input.itemId}/versions`, 'POST', true, body),
            api.request(`/api/library/firm-criteria/${input.itemId}/versions`, 'POST', true, {
              ...body,
              operationId: randomUUID(),
            }),
          ]);
          assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
        },
      );
      await t.test(
        'withdrawal winning an actual item lock prevents in-flight adoption',
        async () => {
          const current = (await service.get(actor, input.itemId)).firmCriteria;
          const v = current.versions.at(-1)!;
          const blocker = await owner!.connect();
          let pending: Promise<Response> | undefined;
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'SELECT id FROM workbench.firm_criteria_items WHERE id=$1 FOR UPDATE',
              [input.itemId],
            );
            pending = api.request(`/api/matters/${matter}/criteria-adoptions`, 'POST', true, {
              setId: randomUUID(),
              operationId: randomUUID(),
              itemId: input.itemId,
              version: v.version,
              sha256: v.sha256,
            });
            await waitForLock();
            // The same owner transaction writes a fully valid event/receipt/outbox before releasing its row lock.
            const op = randomUUID(),
              revision = current.item.revision + 1,
              time = new Date().toISOString();
            await blocker.query(
              'UPDATE workbench.firm_criteria_items SET revision=$2,updated_at=$3 WHERE id=$1',
              [input.itemId, revision, time],
            );
            await blocker.query(
              "INSERT INTO workbench.firm_criteria_publication_events(item_id,revision,version,digest,status,note,actor_id,operation_id,created_at) VALUES($1,$2,$3,$4,'withdrawn','Owned lock-race withdrawal',$5,$6,$7)",
              [input.itemId, revision, v.version, v.sha256, actor, op, time],
            );
            await blocker.query(
              'INSERT INTO workbench.firm_criteria_operations(actor_id,operation_id,item_id,applied_revision,version,digest,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7)',
              [actor, op, input.itemId, revision, v.version, v.sha256, 'a'.repeat(64)],
            );
            await blocker.query(
              "INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,'firm-criteria.withdrawn',$2,$3::jsonb)",
              [
                randomUUID(),
                input.itemId,
                JSON.stringify({ operationId: op, principalId: actor, revision }),
              ],
            );
            await blocker.query('COMMIT');
            assert.equal((await pending).status, 409);
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled(pending ? [pending] : []);
          }
        },
      );
      await t.test(
        'immutable origin and event protections plus complete role readiness survive authored state',
        async () => {
          await assert.rejects(
            app!.query('UPDATE workbench.criteria_library_adoptions SET item_digest=$1', [
              'b'.repeat(64),
            ]),
            { code: '42501' },
          );
          await assert.rejects(
            owner!.query('UPDATE workbench.criteria_library_adoptions SET item_digest=$1', [
              'b'.repeat(64),
            ]),
            { code: '55000' },
          );
          await assert.rejects(
            app!.query('UPDATE workbench.firm_criteria_versions SET metadata=metadata'),
            { code: '42501' },
          );
          await assertNoPrivilegeDrift(app!);
          await owner!.query(
            'GRANT UPDATE(active) ON workbench.criteria_library_publishers TO legal_workbench_app',
          );
          try {
            await assert.rejects(assertNoPrivilegeDrift(app!));
          } finally {
            await owner!.query(
              'REVOKE UPDATE(active) ON workbench.criteria_library_publishers FROM legal_workbench_app',
            );
          }
        },
      );
      await t.test(
        'firm visibility precedes the 100-item page, including withdrawn-only items and exact links',
        async () => {
          await publisher.setPublisher(
            {
              firmId: foreign.principal.firmId,
              principalId: foreign.principal.id,
              active: true,
              expectedRevision: 0,
            },
            'Owned foreign fixture operator',
          );
          // Foreign items must not consume the current firm's first page despite being newer.
          for (let index = 0; index < 102; index++)
            await service.publish(foreign.principal.id, {
              ...input,
              itemId: randomUUID(),
              operationId: randomUUID(),
              title: `Foreign undisclosed item ${index}`,
            });
          const before = await service.list(actor);
          assert.equal(before.items.length, 1);
          assert.equal(before.hasMore, false);
          assert.ok(!JSON.stringify(before).includes('Foreign undisclosed'));
          for (let index = 0; index < 101; index++)
            await service.publish(actor, {
              ...input,
              itemId: randomUUID(),
              operationId: randomUUID(),
              title: `Owned page item ${index}`,
            });
          const page = await service.list(actor);
          assert.equal(page.items.length, 100);
          assert.equal(page.hasMore, true);
          assert.ok(page.items.every((i) => i.title.startsWith('Owned page item')));
          assert.ok(!page.items.some((i) => i.itemId === input.itemId));
          assert.equal((await service.get(actor, input.itemId)).firmCriteria.item.id, input.itemId);
          const one = page.items[0]!;
          await service.withdraw(actor, one.itemId, {
            operationId: randomUUID(),
            expectedRevision: one.revision,
            version: one.version,
            sha256: one.sha256,
            note: 'Owned future-adoption withdrawal',
          });
          await publisher.setPublisher(
            { firmId: firm, principalId: actor, active: false, expectedRevision: 5 },
            'Owned catalog reader profile',
          );
          const ordinary = await service.list(actor);
          assert.equal(ordinary.canPublish, false);
          assert.ok(!ordinary.items.some((i) => i.itemId === one.itemId));
          assert.equal(
            (await service.get(actor, one.itemId)).firmCriteria.publications[0]!.status,
            'withdrawn',
          );
        },
      );
    } finally {
      for (const api of apis) await api.close();
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
