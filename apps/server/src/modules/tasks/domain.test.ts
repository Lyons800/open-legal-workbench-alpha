import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CreateWorkTaskInput, UpdateWorkTaskInput } from '@open-legal-workbench/contracts';
import {
  createWorkTask,
  updateWorkTask,
  validateWorkTask,
  normalizeCreateWorkTaskInput,
  normalizeUpdateWorkTaskInput,
  WorkTaskError,
  type WorkTaskCreationContext,
} from './index.js';

const id = '10000000-0000-4000-8000-000000000001';
const principal = '10000000-0000-4000-8000-000000000002';
const matter = '10000000-0000-4000-8000-000000000003';
const review = '10000000-0000-4000-8000-000000000004';
const other = '10000000-0000-4000-8000-000000000005';
const now = '2026-10-29T12:00:00.000Z';
const later = '2026-10-29T12:01:00.000Z';
const digest = 'a'.repeat(64);
const input: CreateWorkTaskInput = {
  taskId: id,
  operationId: other,
  title: '  Inspect Café 👩🏽‍⚖️ e\u0301  ',
  instructions: '  Preserve exact source wording.\r\nDo not normalize e\u0301 to é.  ',
  dueOn: '2028-02-29',
  reviewId: review,
};
const context: WorkTaskCreationContext = {
  principalId: principal,
  matterId: matter,
  subject: { kind: 'review', reviewId: review, inputSetSha256: digest },
  createdAt: now,
};
const update: UpdateWorkTaskInput = {
  operationId: other,
  expectedRevision: 1,
  title: '  Finish review  ',
  instructions: '',
  status: 'done',
  dueOn: null,
};
const error = (code: WorkTaskError['code']) => (value: unknown) =>
  value instanceof WorkTaskError && value.code === code;

test('creation binds authoritative immutable subject, self ownership and initial task state', () => {
  const originalInput = structuredClone(input);
  const originalContext = structuredClone(context);
  const task = createWorkTask(input, context);
  assert.deepEqual(task, {
    schemaVersion: 1,
    id,
    matterId: matter,
    ownerId: principal,
    createdBy: principal,
    subject: context.subject,
    title: input.title.trim(),
    instructions: input.instructions,
    status: 'todo',
    dueOn: input.dueOn,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  });
  assert.deepEqual(input, originalInput);
  assert.deepEqual(context, originalContext);
  assert.notEqual(task.subject, context.subject);
  assert.equal(Object.isFrozen(task), true);
  assert.equal(Object.isFrozen(task.subject), true);
  const matterTask = createWorkTask(
    { ...input, reviewId: null },
    { ...context, subject: { kind: 'matter' } },
  );
  assert.deepEqual(matterTask.subject, { kind: 'matter' });
});

test('review identity cannot be silently rebound, and clients cannot supply authoritative fields', () => {
  for (const subject of [
    { kind: 'matter' } as const,
    { kind: 'review', reviewId: other, inputSetSha256: digest } as const,
  ])
    assert.throws(
      () => createWorkTask(input, { ...context, subject }),
      error('TASK_SUBJECT_MISMATCH'),
    );
  assert.throws(
    () => createWorkTask({ ...input, reviewId: null }, context),
    error('TASK_SUBJECT_MISMATCH'),
  );
  for (const change of [{ ownerId: other }, { subject: { kind: 'matter' } }, { status: 'done' }])
    assert.throws(() => createWorkTask({ ...input, ...change }, context));
});

test('normalization is deterministic without Unicode or instruction rewriting', () => {
  assert.deepEqual(normalizeCreateWorkTaskInput(input), {
    ...input,
    title: input.title.trim(),
  });
  assert.deepEqual(normalizeUpdateWorkTaskInput(update), { ...update, title: update.title.trim() });
  const task = createWorkTask(input, context);
  assert.equal(task.title.includes('e\u0301'), true);
  assert.equal(task.instructions, input.instructions);
  const unicode = createWorkTask(
    { ...input, title: '😀'.repeat(200), instructions: '😀'.repeat(4_000) },
    context,
  );
  assert.equal(unicode.title.length, 400);
  for (const change of [
    { title: '😀'.repeat(201) },
    { title: ' \t\r\n ' },
    { title: 'bad\0title' },
    { title: '\ud800' },
    { instructions: '\udc00' },
    { instructions: 'bad\0text' },
    { dueOn: '2026-02-29' },
    { dueOn: '2026-04-31' },
  ])
    assert.throws(() => createWorkTask({ ...input, ...change }, context));
});

test('case-only UUID retries normalize to the same canonical request', () => {
  const value: CreateWorkTaskInput = {
    ...input,
    taskId: 'a0000000-0000-4000-8000-000000000001',
    operationId: 'b0000000-0000-4000-8000-000000000002',
    reviewId: 'c0000000-0000-4000-8000-000000000003',
  };
  assert.equal(
    JSON.stringify(normalizeCreateWorkTaskInput(value)),
    JSON.stringify(
      normalizeCreateWorkTaskInput({
        ...value,
        taskId: value.taskId.toUpperCase(),
        operationId: value.operationId.toUpperCase(),
        reviewId: value.reviewId!.toUpperCase(),
      }),
    ),
  );
  const edit = { ...update, operationId: value.operationId };
  assert.equal(
    JSON.stringify(normalizeUpdateWorkTaskInput(edit)),
    JSON.stringify(
      normalizeUpdateWorkTaskInput({ ...edit, operationId: edit.operationId.toUpperCase() }),
    ),
  );
  const task = createWorkTask(
    { ...value, taskId: value.taskId.toUpperCase(), reviewId: value.reviewId!.toUpperCase() },
    {
      ...context,
      subject: { kind: 'review', reviewId: value.reviewId!, inputSetSha256: digest },
    },
  );
  assert.equal(task.id, value.taskId);
  assert.equal(task.subject.kind === 'review' && task.subject.reviewId, value.reviewId);
});

test('edits advance exactly one revision and preserve creation, ownership and exact subject', () => {
  const initial = createWorkTask(input, context);
  const snapshot = structuredClone(initial);
  const done = updateWorkTask(initial, update, { principalId: principal, updatedAt: later });
  assert.equal(done.title, 'Finish review');
  assert.equal(done.instructions, '');
  assert.equal(done.status, 'done');
  assert.equal(done.dueOn, null);
  assert.equal(done.revision, 2);
  assert.equal(done.createdAt, now);
  assert.equal(done.updatedAt, later);
  assert.equal(done.id, initial.id);
  assert.equal(done.matterId, initial.matterId);
  assert.equal(done.ownerId, initial.ownerId);
  assert.equal(done.createdBy, initial.createdBy);
  assert.deepEqual(done.subject, initial.subject);
  assert.deepEqual(initial, snapshot);
  // A task may be reopened; status is not a review approval or irreversible execution effect.
  const reopened = updateWorkTask(
    done,
    { ...update, expectedRevision: 2, status: 'in-progress' },
    { principalId: principal, updatedAt: later },
  );
  assert.equal(reopened.status, 'in-progress');
  assert.equal(reopened.revision, 3);
  assert.deepEqual(reopened.subject, initial.subject);
});

test('stale edits, another owner and revision overflow leave the original untouched', () => {
  const initial = createWorkTask(input, context);
  const done = updateWorkTask(initial, update, { principalId: principal, updatedAt: later });
  assert.throws(
    () => updateWorkTask(done, update, { principalId: principal, updatedAt: later }),
    error('REVISION_CONFLICT'),
  );
  assert.throws(
    () => updateWorkTask(initial, update, { principalId: other, updatedAt: later }),
    error('TASK_OWNER_MISMATCH'),
  );
  assert.throws(
    () =>
      updateWorkTask(
        { ...initial, revision: Number.MAX_SAFE_INTEGER },
        { ...update, expectedRevision: Number.MAX_SAFE_INTEGER },
        { principalId: principal, updatedAt: later },
      ),
    error('REVISION_CONFLICT'),
  );
  for (const change of [{ ownerId: other }, { subject: { kind: 'matter' } }, { reviewId: other }])
    assert.throws(() =>
      updateWorkTask(
        initial,
        { ...update, ...change },
        { principalId: principal, updatedAt: later },
      ),
    );
  assert.equal(initial.revision, 1);
  assert.equal(initial.status, 'todo');
});

test('stored snapshots retain self ownership, normalized titles and monotonic server times', () => {
  const task = createWorkTask(input, context);
  for (const change of [
    { ownerId: other },
    { title: '  unnormalized  ' },
    { updatedAt: '2026-10-29T11:00:00.000Z' },
  ])
    assert.throws(() => validateWorkTask({ ...task, ...change }), error('INVALID_WORK_TASK'));
  assert.throws(
    () =>
      updateWorkTask(task, update, {
        principalId: principal,
        updatedAt: '2026-10-29T11:59:59.000Z',
      }),
    error('INVALID_WORK_TASK'),
  );
  assert.throws(() => validateWorkTask({ ...task, dueOn: '2026-02-30' }));
});
