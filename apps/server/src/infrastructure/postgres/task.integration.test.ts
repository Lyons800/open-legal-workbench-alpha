import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import type { CreateWorkTaskInput, WorkTask } from '@open-legal-workbench/contracts';
import { TaskConflict } from '../../application/taskports.js';
import { WorkTaskError } from '../../modules/tasks/index.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { prepareApplicationRole } from './application-role.js';
import { IdentityRepository } from './identity-repository.js';
import { migrate } from './migrate.js';
import { WorkbenchRepository } from './repository.js';
import { TaskRepository } from './task-repository.js';

const input = (reviewId: string | null = null): CreateWorkTaskInput => ({
  taskId: randomUUID(),
  operationId: randomUUID(),
  title: 'Owned synthetic task 😀',
  instructions: 'Check e\u0301 and é exactly.\nKeep source evidence.',
  dueOn: '2026-11-03',
  reviewId,
});
const update = (task: WorkTask) => ({
  operationId: randomUUID(),
  expectedRevision: task.revision,
  title: task.title,
  instructions: task.instructions,
  status: 'in-progress' as const,
  dueOn: task.dueOn,
});
const conflict = (code: TaskConflict['code']) => (error: unknown) =>
  error instanceof TaskConflict && error.code === code;

test(
  'manual tasks preserve ownership, exact review restrictions and atomic operation history',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'An explicit disposable test cluster is required');
    const admin = new pg.Pool({ connectionString });
    const address = new URL(connectionString);
    const databaseName = `legal_tasks_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined;
    let app: pg.Pool | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appAddress.toString(), max: 8 });
      const tasks = new TaskRepository(app);
      const f = await createModelReviewFixture(owner, app);
      const foreign = await createModelReviewFixture(owner, app);
      const actor = f.principal.id;
      const matter = f.matter.id;
      const colleague = await new IdentityRepository(owner).provisionPrincipal(
        { id: randomUUID(), firmId: f.principal.firmId, displayName: 'Owned task colleague' },
        'Owned task test',
      );
      await owner.query(
        'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
        [matter, colleague.id, f.principal.firmId],
      );
      const create = async (request = input()) => {
        const result = await tasks.create(actor, matter, request);
        assert.ok(result);
        return result;
      };

      await t.test(
        'current state persists across repository restart and old receipts retain applied revision',
        async () => {
          const request = input(f.review.id);
          const first = await create(request);
          assert.deepEqual(first.task.subject, {
            kind: 'review',
            reviewId: f.review.id,
            inputSetSha256: f.review.inputSetSha256,
          });
          const change = update(first.task);
          const second = await tasks.update(actor, matter, first.task.id, change);
          assert.ok(second);
          assert.equal(second.task.revision, 2);
          const originalReplay = await tasks.create(actor, matter, request);
          assert.equal(originalReplay?.replay, true);
          assert.equal(originalReplay.receipt.appliedRevision, 1);
          assert.equal(originalReplay.task.revision, 2);
          const third = await tasks.update(actor, matter, first.task.id, {
            ...update(second.task),
            status: 'done',
          });
          assert.ok(third);
          const replay = await tasks.update(actor, matter, first.task.id, change);
          assert.equal(replay?.receipt.appliedRevision, 2);
          assert.equal(replay.task.revision, 3);
          assert.equal(replay.task.status, 'done');
          assert.deepEqual(
            await new TaskRepository(app!).get(actor, matter, first.task.id),
            third.task,
          );
          assert.equal(
            (
              await owner!.query<{ revision: string }>(
                'SELECT revision FROM workbench.review_cases WHERE id=$1',
                [f.review.id],
              )
            ).rows[0]?.revision,
            '0',
          );
          assert.equal(
            (
              await owner!.query<{ n: number }>(
                'SELECT count(*)::int AS n FROM workbench.work_task_events WHERE task_id=$1',
                [first.task.id],
              )
            ).rows[0]?.n,
            3,
          );
          assert.equal(
            (
              await owner!.query<{ n: number }>(
                'SELECT count(*)::int AS n FROM workbench.outbox WHERE aggregate_id=$1',
                [first.task.id],
              )
            ).rows[0]?.n,
            3,
          );
          await assert.rejects(
            tasks.create(actor, matter, { ...request, title: 'Changed request' }),
            conflict('TASK_OPERATION_CONFLICT'),
          );
          await assert.rejects(
            tasks.update(actor, matter, first.task.id, {
              ...change,
              instructions: 'Changed operation body',
            }),
            conflict('TASK_OPERATION_CONFLICT'),
          );
          await assert.rejects(
            tasks.create(actor, matter, { ...input(), operationId: request.operationId }),
            conflict('TASK_OPERATION_CONFLICT'),
          );
        },
      );

      await t.test('owner, matter and firm boundaries apply even to readable reviews', async () => {
        const own = await create();
        assert.equal(await tasks.get(colleague.id, matter, own.task.id), null);
        assert.equal(await tasks.update(colleague.id, matter, own.task.id, update(own.task)), null);
        assert.deepEqual((await tasks.list(colleague.id, matter))?.tasks, []);
        assert.equal(await tasks.get(foreign.principal.id, matter, own.task.id), null);
        assert.equal(await tasks.get(actor, foreign.matter.id, own.task.id), null);
        assert.equal(await tasks.create(actor, matter, input(foreign.review.id)), null);
        assert.equal(await tasks.create(actor, matter, input(randomUUID())), null);
        assert.equal(
          await tasks.create(colleague.id, matter, { ...input(), taskId: own.task.id }),
          null,
        );
        assert.equal(
          await tasks.create(foreign.principal.id, foreign.matter.id, {
            ...input(),
            taskId: own.task.id,
          }),
          null,
        );
        const otherMatter = await new WorkbenchRepository(app!).createMatter(actor, {
          id: randomUUID(),
          reference: randomUUID(),
          title: 'Owned second task matter',
          jurisdiction: 'ireland',
        });
        assert.equal(
          await tasks.create(actor, otherMatter.id, { ...input(), taskId: own.task.id }),
          null,
        );
      });

      await t.test(
        'all review sources authorize list/detail/create/mutate and historical replay',
        async () => {
          const request = input(f.review.id);
          const linked = await create(request);
          const change = update(linked.task);
          const changed = await tasks.update(actor, matter, linked.task.id, change);
          assert.ok(changed);
          const standalone = await create();
          const source = f.sources[1].documentVersionId;
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [source, actor],
          );
          assert.equal(await tasks.get(actor, matter, linked.task.id), null);
          assert.equal(await tasks.create(actor, matter, input(f.review.id)), null);
          assert.equal(await tasks.create(actor, matter, request), null);
          assert.equal(
            await tasks.create(actor, matter, { ...input(), taskId: linked.task.id }),
            null,
            'A standalone create cannot probe or overwrite a source-inaccessible existing task',
          );
          assert.equal(await tasks.update(actor, matter, linked.task.id, change), null);
          assert.equal(
            await tasks.update(actor, matter, linked.task.id, update(changed.task)),
            null,
          );
          const listed = await tasks.list(actor, matter);
          assert.ok(listed);
          assert.equal(
            listed.tasks.some((task) => task.subject.kind === 'review'),
            false,
          );
          assert.ok(listed.tasks.some((task) => task.id === standalone.task.id));
          assert.equal(
            (await tasks.list(actor))?.tasks.some((task) => task.id === linked.task.id),
            false,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [source, actor],
          );
          assert.equal((await tasks.create(actor, matter, request))?.task.revision, 2);
          await owner!.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [matter, actor],
          );
          assert.equal(await tasks.list(actor, matter), null);
          assert.equal(await tasks.get(actor, matter, standalone.task.id), null);
          assert.equal(await tasks.create(actor, matter, request), null);
          assert.equal(
            await tasks.update(actor, matter, standalone.task.id, update(standalone.task)),
            null,
          );
          assert.deepEqual((await tasks.list(actor))?.tasks, []);
          await owner!.query(
            'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
            [matter, actor],
          );
        },
      );

      await t.test(
        'concurrent CAS edits have one winner while exact concurrent retries share one event',
        async () => {
          const first = await create();
          const a = update(first.task);
          const edits = await Promise.allSettled([
            tasks.update(actor, matter, first.task.id, a),
            tasks.update(actor, matter, first.task.id, {
              ...a,
              operationId: randomUUID(),
              title: 'Concurrent alternative',
            }),
          ]);
          assert.equal(edits.filter((result) => result.status === 'fulfilled').length, 1);
          const rejected = edits.find((result) => result.status === 'rejected');
          assert.ok(
            rejected?.status === 'rejected' &&
              rejected.reason instanceof WorkTaskError &&
              rejected.reason.code === 'REVISION_CONFLICT',
          );
          const current = await tasks.get(actor, matter, first.task.id);
          assert.ok(current);
          const exact = update(current);
          const retries = await Promise.all([
            tasks.update(actor, matter, first.task.id, exact),
            tasks.update(actor, matter, first.task.id, exact),
          ]);
          assert.deepEqual(retries.map((result) => result?.replay).sort(), [false, true]);
          assert.equal((await tasks.get(actor, matter, first.task.id))?.revision, 3);
          const simultaneous = input();
          const creates = await Promise.all([
            tasks.create(actor, matter, simultaneous),
            tasks.create(actor, matter, simultaneous),
          ]);
          assert.deepEqual(creates.map((result) => result?.replay).sort(), [false, true]);
        },
      );

      await t.test(
        'creation serializes a shared task ID across distinct operations and owners',
        async () => {
          const request = input();
          const competing = await Promise.allSettled([
            tasks.create(actor, matter, request),
            tasks.create(actor, matter, {
              ...request,
              operationId: randomUUID(),
              title: 'Other create',
            }),
          ]);
          assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1);
          const rejected = competing.find((result) => result.status === 'rejected');
          assert.ok(rejected?.status === 'rejected' && conflict('TASK_EXISTS')(rejected.reason));
          assert.equal(
            (
              await owner!.query<{ n: number }>(
                'SELECT count(*)::int AS n FROM workbench.work_task_events WHERE task_id=$1',
                [request.taskId],
              )
            ).rows[0]?.n,
            1,
          );
          const shared = input();
          const owners = await Promise.all([
            tasks.create(actor, matter, shared),
            tasks.create(colleague.id, matter, { ...shared, operationId: randomUUID() }),
          ]);
          assert.equal(owners.filter((result) => result === null).length, 1);
          assert.equal(owners.filter((result) => result !== null).length, 1);
          assert.equal(
            (
              await owner!.query<{ n: number }>(
                'SELECT count(*)::int AS n FROM workbench.work_task_events WHERE task_id=$1',
                [shared.taskId],
              )
            ).rows[0]?.n,
            1,
          );
        },
      );

      await t.test('outbox failure rolls back task, event and operation receipt', async () => {
        const request = input();
        await owner!
          .query(`CREATE FUNCTION workbench.reject_task_test_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type LIKE 'work-task.%' THEN RAISE EXCEPTION 'Owned synthetic outbox refusal'; END IF; RETURN NEW; END; $$;
        CREATE TRIGGER task_test_outbox BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.reject_task_test_outbox()`);
        try {
          await assert.rejects(
            tasks.create(actor, matter, request),
            /Owned synthetic outbox refusal/,
          );
          for (const table of ['work_tasks', 'work_task_events', 'work_task_operations']) {
            const key = table === 'work_tasks' ? 'id' : 'task_id';
            assert.equal(
              (
                await owner!.query<{ n: number }>(
                  `SELECT count(*)::int AS n FROM workbench.${table} WHERE ${key}=$1`,
                  [request.taskId],
                )
              ).rows[0]?.n,
              0,
            );
          }
        } finally {
          await owner!.query(
            'DROP TRIGGER task_test_outbox ON workbench.outbox; DROP FUNCTION workbench.reject_task_test_outbox()',
          );
        }
        assert.equal((await create(request)).replay, false);
      });

      await t.test(
        'role grants and triggers protect task identity and immutable history',
        async () => {
          const first = await create();
          await assert.rejects(
            app!.query('UPDATE workbench.work_tasks SET owner_id=$1 WHERE id=$2', [
              colleague.id,
              first.task.id,
            ]),
            /permission denied/,
          );
          await assert.rejects(
            app!.query('DELETE FROM workbench.work_tasks WHERE id=$1', [first.task.id]),
            /permission denied/,
          );
          await assert.rejects(
            app!.query('UPDATE workbench.work_task_events SET kind=$1 WHERE task_id=$2', [
              'update',
              first.task.id,
            ]),
            /permission denied/,
          );
          await assert.rejects(
            app!.query('DELETE FROM workbench.work_task_operations WHERE task_id=$1', [
              first.task.id,
            ]),
            /permission denied/,
          );
          await assert.rejects(
            owner!.query('UPDATE workbench.work_task_events SET kind=$1 WHERE task_id=$2', [
              'update',
              first.task.id,
            ]),
            /Immutable/,
          );
          await assert.rejects(
            owner!.query(
              'UPDATE workbench.work_tasks SET review_id=$1,input_set_sha256=$2 WHERE id=$3',
              [f.review.id, f.review.inputSetSha256, first.task.id],
            ),
            /Immutable task context/,
          );
        },
      );

      await t.test(
        'database rejects absent subject or nullable review digest bindings',
        async () => {
          const first = (await create()).task;
          const insert = (
            id: string,
            reviewId: string | null,
            digest: string | null,
            metadata: unknown,
          ) =>
            owner!.query(
              `INSERT INTO workbench.work_tasks(id,matter_id,firm_id,owner_id,created_by,review_id,input_set_sha256,revision,created_at,updated_at,metadata)
          VALUES($1,$2,$3,$4,$4,$5,$6,1,$7,$7,$8::jsonb)`,
              [
                id,
                matter,
                f.principal.firmId,
                actor,
                reviewId,
                digest,
                first.createdAt,
                JSON.stringify(metadata),
              ],
            );
          const missingSubject = randomUUID();
          const { subject, ...withoutSubject } = first;
          assert.equal(subject.kind, 'matter');
          await assert.rejects(
            insert(missingSubject, null, null, { ...withoutSubject, id: missingSubject }),
            /check constraint/,
          );
          const missingDigest = randomUUID();
          await assert.rejects(
            insert(missingDigest, f.review.id, null, {
              ...first,
              id: missingDigest,
              subject: { kind: 'review', reviewId: f.review.id, inputSetSha256: null },
            }),
            /check constraint/,
          );
        },
      );

      await t.test(
        'bounded history refuses a new mutation while keeping exact replay available',
        async () => {
          let current = (await create()).task;
          const original = current;
          let last = update(current);
          for (let revision = 2; revision <= 1000; revision++) {
            last = update(current);
            const changed = await tasks.update(actor, matter, current.id, last);
            assert.ok(changed);
            current = changed.task;
          }
          const replay = await tasks.update(actor, matter, current.id, last);
          assert.equal(replay?.replay, true);
          assert.equal(replay.task.revision, 1000);
          await assert.rejects(
            tasks.update(actor, matter, current.id, update(current)),
            conflict('TASK_HISTORY_LIMIT'),
          );
          assert.equal(
            (
              await owner!.query<{ n: number }>(
                'SELECT count(*)::int AS n FROM workbench.work_task_events WHERE task_id=$1',
                [original.id],
              )
            ).rows[0]?.n,
            1000,
          );
        },
      );

      await t.test(
        'authority filters precede cap and queues order unfinished tasks and due dates',
        async () => {
          const queue = await createModelReviewFixture(owner!, app!);
          for (let index = 0; index < 101; index++)
            await tasks.create(queue.principal.id, queue.matter.id, {
              ...input(queue.review.id),
              title: `Restricted ${index}`,
            });
          const visible = await tasks.create(queue.principal.id, queue.matter.id, {
            ...input(),
            title: 'Visible standalone',
            dueOn: null,
          });
          assert.ok(visible);
          assert.equal((await tasks.list(queue.principal.id))?.hasMore, true);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [queue.sources[1].documentVersionId, queue.principal.id],
          );
          const filtered = await tasks.list(queue.principal.id);
          assert.deepEqual(
            filtered?.tasks.map((task) => task.id),
            [visible.task.id],
          );
          assert.equal(filtered.hasMore, false);
          const due = await tasks.create(queue.principal.id, queue.matter.id, {
            ...input(),
            dueOn: '2026-10-30',
          });
          assert.ok(due);
          assert.equal((await tasks.list(queue.principal.id))?.tasks[0]?.id, due.task.id);
          await tasks.update(queue.principal.id, queue.matter.id, due.task.id, {
            ...update(due.task),
            status: 'done',
          });
          assert.equal((await tasks.list(queue.principal.id))?.tasks[0]?.id, visible.task.id);
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
