import assert from 'node:assert/strict';
import test from 'node:test';
import type { WorkTask, WorkTaskMutation } from '@open-legal-workbench/contracts';
import {
  isTaskOverdue,
  localDate,
  validateTask,
  validateTaskList,
  validateTaskMutation,
} from './tasks/model.ts';
import type { TaskCommand } from './tasks/model.ts';

const id = '00000000-0000-4000-8000-000000000001';
const matterId = '00000000-0000-4000-8000-000000000002';
const ownerId = '00000000-0000-4000-8000-000000000003';
const reviewId = '00000000-0000-4000-8000-000000000004';
const operationId = '00000000-0000-4000-8000-000000000005';
const digest = 'a'.repeat(64);
const task: WorkTask = {
  schemaVersion: 1,
  id,
  matterId,
  ownerId,
  createdBy: ownerId,
  subject: { kind: 'review', reviewId, inputSetSha256: digest },
  title: 'Check the notice clause',
  instructions: 'Read the linked sources.',
  status: 'todo',
  dueOn: '2026-11-02',
  revision: 1,
  createdAt: '2026-10-29T12:00:00.000Z',
  updatedAt: '2026-10-29T12:00:00.000Z',
};
const command: TaskCommand = {
  kind: 'create',
  matterId,
  inputSetSha256: digest,
  input: {
    taskId: id,
    operationId,
    title: task.title,
    instructions: task.instructions,
    dueOn: task.dueOn,
    reviewId,
  },
};
const response = (value: WorkTask = task): WorkTaskMutation => ({
  task: value,
  receipt: { taskId: id, operationId, appliedRevision: 1 },
  replay: false,
});

test('task acknowledgement binds owner, matter, task, receipt and immutable review input identity', () => {
  validateTaskMutation(response(), command, ownerId);
  for (const wrong of [
    { ...task, ownerId: matterId },
    { ...task, createdBy: matterId },
    { ...task, matterId: id },
    { ...task, id: matterId },
    { ...task, subject: { kind: 'review' as const, reviewId, inputSetSha256: 'b'.repeat(64) } },
  ])
    assert.throws(() => validateTaskMutation(response(wrong), command, ownerId));
  assert.throws(() =>
    validateTaskMutation(
      { ...response(), receipt: { taskId: id, operationId: id, appliedRevision: 1 } },
      command,
      ownerId,
    ),
  );
});
test('historical replay validates its original receipt while allowing a newer current task', () => {
  validateTaskMutation(
    {
      ...response({ ...task, revision: 3, title: 'A later saved title', status: 'done' }),
      replay: true,
    },
    command,
    ownerId,
  );
  assert.throws(() => validateTaskMutation(response({ ...task, revision: 3 }), command, ownerId));
  assert.throws(() =>
    validateTaskMutation(
      { ...response(), receipt: { taskId: id, operationId, appliedRevision: 2 }, replay: true },
      command,
      ownerId,
    ),
  );
});
test('reordered subject properties remain the same identity, changed review inputs do not', () => {
  const update: TaskCommand = {
    kind: 'update',
    matterId,
    taskId: id,
    subject: task.subject,
    input: {
      operationId,
      expectedRevision: 1,
      title: task.title,
      instructions: task.instructions,
      dueOn: task.dueOn,
      status: 'in-progress',
    },
  };
  const next = {
    ...task,
    revision: 2,
    status: 'in-progress' as const,
    subject: { inputSetSha256: digest, reviewId, kind: 'review' as const },
  };
  const result = {
    task: next,
    receipt: { taskId: id, operationId, appliedRevision: 2 },
    replay: false,
  };
  validateTaskMutation(result, update, ownerId);
  assert.throws(() =>
    validateTaskMutation(
      {
        ...result,
        task: { ...next, subject: { ...next.subject, inputSetSha256: 'b'.repeat(64) } },
      },
      update,
      ownerId,
    ),
  );
});
test('lists reject duplicated, wrong-scope and wrong-owner rows before disclosure', () => {
  const list = {
    tasks: [task],
    scope: 'current-principal-owned-authorized' as const,
    limit: 100 as const,
    hasMore: false,
    observedAt: task.updatedAt,
  };
  validateTaskList(list, ownerId, matterId);
  assert.throws(() => validateTaskList({ ...list, tasks: [task, task] }, ownerId, matterId));
  assert.throws(() => validateTaskList(list, id, null));
  assert.throws(() => validateTaskList(list, ownerId, id));
});
test('date-only due state uses the local day and completed tasks are never overdue', () => {
  assert.equal(localDate(new Date(2026, 9, 29, 23, 59)), '2026-10-29');
  assert.equal(isTaskOverdue(task, '2026-11-02'), false);
  assert.equal(isTaskOverdue(task, '2026-11-03'), true);
  assert.equal(isTaskOverdue({ ...task, status: 'done' }, '2026-11-03'), false);
  assert.equal(isTaskOverdue({ ...task, dueOn: null }, '2026-11-03'), false);
});
test('exact detail preserves the known list subject and immutable creation identity', () => {
  validateTask({ ...task, revision: 2 }, ownerId, matterId, id, task);
  assert.throws(() =>
    validateTask({ ...task, subject: { kind: 'matter' } }, ownerId, matterId, id, task),
  );
  assert.throws(() =>
    validateTask(
      { ...task, createdAt: task.createdAt.replace('12:', '13:') },
      ownerId,
      matterId,
      id,
      task,
    ),
  );
});
