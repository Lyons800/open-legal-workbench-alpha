import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContract, type CreateWorkTaskInput, type WorkTask } from './index.js';
import { parseContract as browserParse } from './browser.js';

const id = '10000000-0000-4000-8000-000000000001';
const second = '10000000-0000-4000-8000-000000000002';
const timestamp = '2026-10-29T12:00:00.000Z';
const task: WorkTask = {
  schemaVersion: 1,
  id,
  matterId: id,
  ownerId: id,
  createdBy: id,
  subject: { kind: 'review', reviewId: second, inputSetSha256: 'a'.repeat(64) },
  title: 'Review synthetic lease',
  instructions: 'Check Café 👩🏽‍⚖️ and e\u0301; preserve exact wording.\r\n',
  status: 'todo',
  dueOn: '2028-02-29',
  revision: 1,
  createdAt: timestamp,
  updatedAt: timestamp,
};
const create: CreateWorkTaskInput = {
  taskId: id,
  operationId: second,
  title: task.title,
  instructions: task.instructions,
  dueOn: task.dueOn,
  reviewId: second,
};
const update = {
  operationId: second,
  expectedRevision: 1,
  title: task.title,
  instructions: task.instructions,
  status: 'in-progress',
  dueOn: null,
};

test('tasks have identical closed contracts on the server and CSP-safe browser', () => {
  for (const parse of [parseContract, browserParse]) {
    assert.deepEqual(parse('work-task', task), task);
    assert.deepEqual(parse('work-task-response', { task }), { task });
    assert.deepEqual(parse('create-work-task-input', create), create);
    assert.deepEqual(parse('update-work-task-input', update), update);
    assert.deepEqual(parse('work-task', { ...task, subject: { kind: 'matter' } }).subject, {
      kind: 'matter',
    });
    for (const value of [
      { ...task, schemaVersion: 2 },
      { ...task, revision: 0 },
      { ...task, revision: Number.MAX_SAFE_INTEGER + 1 },
      { ...task, status: 'needs-review' },
      { ...task, subject: { kind: 'review', reviewId: second } },
      { ...task, subject: { kind: 'matter', reviewId: second } },
      { ...task, subject: { ...task.subject, title: 'Derived title' } },
      { ...task, execution: { runId: id } },
    ])
      assert.throws(() => parse('work-task', value));
    for (const addition of [
      { ownerId: second },
      { createdBy: second },
      { matterId: second },
      { subject: task.subject },
      { inputSetSha256: 'b'.repeat(64) },
      { status: 'done' },
    ])
      assert.throws(() => parse('create-work-task-input', { ...create, ...addition }));
    for (const addition of [
      { taskId: second },
      { ownerId: second },
      { subject: { kind: 'matter' } },
      { reviewId: second },
      { expectedRevision: 0 },
      { expectedRevision: '1' },
    ])
      assert.throws(() => parse('update-work-task-input', { ...update, ...addition }));
    for (const key of Object.keys(task)) {
      const incomplete = Object.fromEntries(
        Object.entries(task).filter(([field]) => field !== key),
      );
      assert.throws(() => parse('work-task', incomplete));
    }
  }
});

test('due dates are real calendar dates without time, offset or silent rollover', () => {
  for (const parse of [parseContract, browserParse]) {
    for (const dueOn of [null, '2026-10-29', '2028-02-29', '2000-02-29', '2026-12-31'])
      assert.equal(parse('create-work-task-input', { ...create, dueOn }).dueOn, dueOn);
    for (const dueOn of [
      '2026-02-29',
      '1900-02-29',
      '2026-04-31',
      '2026-02-30',
      '2026-00-01',
      '2026-13-01',
      '2026-10-00',
      '2026-1-01',
      '2026-10-29T00:00:00Z',
      ' 2026-10-29',
      '',
    ]) {
      assert.throws(() => parse('create-work-task-input', { ...create, dueOn }));
      assert.throws(() => parse('update-work-task-input', { ...update, dueOn }));
      assert.throws(() => parse('work-task', { ...task, dueOn }));
    }
  }
});

test('task text bounds count Unicode code points and reject invalid scalar strings', () => {
  for (const parse of [parseContract, browserParse]) {
    assert.equal(
      parse('create-work-task-input', {
        ...create,
        title: '😀'.repeat(200),
        instructions: '😀'.repeat(4_000),
      }).title.length,
      400,
    );
    assert.equal(parse('create-work-task-input', { ...create, instructions: '' }).instructions, '');
    for (const title of ['', ' \t\r\n ', '😀'.repeat(201), 'bad\0title', '\ud800', '\udc00'])
      assert.throws(() => parse('create-work-task-input', { ...create, title }));
    for (const instructions of ['😀'.repeat(4_001), 'bad\0text', '\ud800', '\udc00'])
      assert.throws(() => parse('create-work-task-input', { ...create, instructions }));
    assert.equal(parse('work-task', task).instructions, task.instructions);
  }
});

test('bounded task lists disclose scope and replay receipts permit a later current revision', () => {
  const list = {
    tasks: [task],
    scope: 'current-principal-owned-authorized',
    limit: 100,
    hasMore: true,
    observedAt: timestamp,
  };
  const mutation = {
    task: { ...task, revision: 3, status: 'done' },
    receipt: { operationId: second, taskId: id, appliedRevision: 1 },
    replay: true,
  };
  for (const parse of [parseContract, browserParse]) {
    assert.deepEqual(parse('work-task-list', list), list);
    assert.equal(parse('work-task-list', { ...list, tasks: [] }).tasks.length, 0);
    assert.equal(
      parse('work-task-list', { ...list, tasks: Array(100).fill(task) }).tasks.length,
      100,
    );
    for (const change of [
      { tasks: Array(101).fill(task) },
      { scope: 'all-matter-tasks' },
      { limit: 50 },
      { hasMore: 'true' },
      { total: 500 },
    ])
      assert.throws(() => parse('work-task-list', { ...list, ...change }));
    assert.equal(parse('work-task-mutation', mutation).task.revision, 3);
    assert.equal(parse('work-task-mutation', mutation).receipt.appliedRevision, 1);
    for (const receipt of [
      { ...mutation.receipt, appliedRevision: 0 },
      { ...mutation.receipt, oldTask: task },
    ])
      assert.throws(() => parse('work-task-mutation', { ...mutation, receipt }));
  }
});
