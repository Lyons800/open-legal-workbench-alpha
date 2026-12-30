import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContract, type CreateModelReviewRunInput } from './index.js';
import { parseContract as browserParse } from './browser.js';
const id = '10000000-0000-4000-8000-000000000001';
const second = '10000000-0000-4000-8000-000000000002';
const request = (): CreateModelReviewRunInput => ({
  profileId: 'review',
  inputs: [{ documentVersionId: id, role: 'contract' }],
  criteria: [{ id: 'notice', text: 'Check the notice period 🧾.' }],
  idempotencyKey: id,
  expectedReviewRevision: 0,
});
test('new model-review contracts validate through both Node and CSP-safe browser entry points', () => {
  assert.deepEqual(
    parseContract('create-model-review-run-input', request()),
    browserParse('create-model-review-run-input', request()),
  );
  const run = {
    id,
    matterId: id,
    reviewId: id,
    status: 'queued',
    phase: 'response-recorded',
    attempt: 2,
    createdAt: '2026-10-27T00:00:00.000Z',
    updatedAt: '2026-10-27T00:00:00.000Z',
  };
  assert.deepEqual(
    parseContract('model-review-run-response', { run }),
    browserParse('model-review-run-response', { run }),
  );
  assert.deepEqual(parseContract('model-review-run-list', { runs: [run] }), { runs: [run] });
});
test('source roles require one contract and at most one amendment in either order', () => {
  for (const inputs of [
    [
      { documentVersionId: id, role: 'contract' },
      { documentVersionId: second, role: 'amendment' },
    ],
    [
      { documentVersionId: second, role: 'amendment' },
      { documentVersionId: id, role: 'contract' },
    ],
  ])
    assert.deepEqual(
      parseContract('create-model-review-run-input', { ...request(), inputs }).inputs,
      inputs,
    );
  for (const inputs of [
    [],
    [{ documentVersionId: id, role: 'amendment' }],
    [
      { documentVersionId: id, role: 'contract' },
      { documentVersionId: second, role: 'contract' },
    ],
  ])
    for (const parse of [parseContract, browserParse])
      assert.throws(() => parse('create-model-review-run-input', { ...request(), inputs }));
});
test('request rejects caller authority, unknown fields and imprecise revisions', () => {
  for (const change of [
    { principalId: id },
    { configurationSha256: 'a'.repeat(64) },
    { idempotencyKey: 'not-a-uuid' },
    { expectedReviewRevision: Number.MAX_SAFE_INTEGER + 1 },
    { criteria: [] },
    {
      criteria: [
        { id: 'same', text: 'same' },
        { id: 'same', text: 'same' },
      ],
    },
  ])
    for (const parse of [parseContract, browserParse])
      assert.throws(() => parse('create-model-review-run-input', { ...request(), ...change }));
});
test('B status cannot expose raw receipts, worker authority or a completed assessment', () => {
  const run = {
    id,
    matterId: id,
    reviewId: id,
    status: 'running',
    phase: 'dispatching',
    attempt: 1,
    createdAt: '2026-10-27T00:00:00.000Z',
    updatedAt: '2026-10-27T00:00:00.000Z',
  };
  for (const change of [
    { receipt: { body: 'owned synthetic receipt' } },
    { lease: { workerId: 'worker', token: 1 } },
    { status: 'completed' },
    { phase: 'succeeded' },
    { errorCode: 'provider raw error' },
  ])
    for (const parse of [parseContract, browserParse])
      assert.throws(() => parse('model-review-run-status', { ...run, ...change }));
});
