import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CriterionAssessmentsOutputJsonSchema, parseContract } from './index.js';
import { parseContract as browserParse } from './browser.js';

const id = '20000000-0000-4000-8000-000000000001';
const second = '20000000-0000-4000-8000-000000000002';
const digest = 'a'.repeat(64);
const run = {
  id,
  matterId: id,
  reviewId: id,
  status: 'completed',
  phase: 'published',
  attempt: 1,
  resultId: second,
  createdAt: '2026-10-27T00:00:00.000Z',
  updatedAt: '2026-10-27T00:00:00.000Z',
};
const output = () => ({
  schemaVersion: 1,
  assessments: [
    {
      criterionId: 'notice',
      outcome: 'evidenced-issue',
      explanation: 'Owned synthetic explanation.',
      limitations: ['Human review required.'],
      citations: [{ segmentId: 'seg-' + digest, quote: '\uFEFFCafé “notice” 👩🏽‍⚖️ e\u0301' }],
      suggestion: { title: 'Check notice', details: 'Reconcile the documents.' },
    },
  ],
});

test('C wire admits published assessments without widening the legacy B status contract', () => {
  for (const parse of [parseContract, browserParse]) {
    assert.deepEqual(parse('assessment-run-response', { run }), { run });
    assert.throws(() => parse('model-review-run-response', { run }));
    assert.equal(parse('assessment-run-list', { runs: [run] }).runs[0]?.resultId, second);
    assert.throws(() =>
      parse('assessment-run-list', { runs: Array.from({ length: 201 }, () => run) }),
    );
    for (const hidden of [
      { receipt: { raw: 'body' } },
      { manifest: {} },
      { lease: { workerId: 'worker' } },
      { status: 'succeeded' },
      { phase: 'complete' },
      { errorCode: 'unbounded provider text' },
    ])
      assert.throws(() => parse('assessment-run-status', { ...run, ...hidden }));
  }
});

test('structured assessment output requires every nested field and accepts exact Unicode quotes', () => {
  const value = output();
  for (const parse of [parseContract, browserParse]) {
    assert.equal(
      parse('criterion-assessments-output', value).assessments[0]?.citations[0]?.quote,
      value.assessments[0]?.citations[0]?.quote,
    );
    const row = value.assessments[0]!;
    for (const assessments of [
      [],
      Array.from({ length: 11 }, () => row),
      [{ ...row, unsupported: true }],
      [{ ...row, citations: [{ ...row.citations[0], startByte: 0 }] }],
      [{ ...row, suggestion: { title: 'Check', details: 'Text', spanIds: [id] } }],
      [{ ...row, outcome: 'approved' }],
      [{ ...row, explanation: '  ' }],
      [{ ...row, explanation: '😀'.repeat(12001) }],
    ])
      assert.throws(() => parse('criterion-assessments-output', { ...value, assessments }));
    for (const key of [
      'criterionId',
      'outcome',
      'explanation',
      'limitations',
      'citations',
      'suggestion',
    ]) {
      const missing = Object.fromEntries(Object.entries(row).filter(([name]) => name !== key));
      assert.throws(() =>
        parse('criterion-assessments-output', { ...value, assessments: [missing] }),
      );
    }
    assert.deepEqual(
      parse('criterion-assessments-output', {
        ...value,
        assessments: [{ ...row, suggestion: null }],
      }).assessments[0]?.suggestion,
      null,
    );
  }
});

test('C enqueue and promotion inputs retain strict roles, human-authored content and optimistic concurrency', () => {
  const request = {
    profileId: 'review',
    inputs: [
      { documentVersionId: id, role: 'contract' },
      { documentVersionId: second, role: 'amendment' },
    ],
    criteria: [{ id: 'notice', text: 'Check notice.' }],
    idempotencyKey: id,
    expectedReviewRevision: 1,
  };
  const promotion = {
    criterionId: 'notice',
    title: 'Human title',
    details: 'Human details.',
    expectedReviewRevision: 1,
    idempotencyKey: id,
  };
  for (const parse of [parseContract, browserParse]) {
    assert.deepEqual(parse('create-assessment-run-input', request), request);
    assert.deepEqual(parse('promote-assessment-input', promotion), promotion);
    for (const change of [
      { inputs: [] },
      { inputs: [{ documentVersionId: id, role: 'amendment' }] },
      { principalId: id },
      { configurationSha256: digest },
      { expectedReviewRevision: Number.MAX_SAFE_INTEGER + 1 },
    ])
      assert.throws(() => parse('create-assessment-run-input', { ...request, ...change }));
    for (const change of [
      { title: '  ' },
      { expectedReviewRevision: -1 },
      { spanIds: [id] },
      { findingId: id },
      { criterionId: 'unknown ID' },
      { idempotencyKey: 'not-a-uuid' },
    ])
      assert.throws(() => parse('promote-assessment-input', { ...promotion, ...change }));
  }
});

test('provider dialect is a frozen projection of the canonical schema with every object closed and required', () => {
  const forbidden = new Set([
    '$id',
    '$schema',
    '$ref',
    'const',
    'format',
    'pattern',
    'minLength',
    'maxLength',
    'minItems',
    'maxItems',
    'uniqueItems',
  ]);
  function visit(value: unknown): void {
    if (typeof value !== 'object' || value === null) return;
    assert.equal(Object.isFrozen(value), true);
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const schema = value as Record<string, unknown>;
    for (const key of Object.keys(schema)) assert.equal(forbidden.has(key), false, key);
    if (schema.type === 'object') {
      assert.equal(schema.additionalProperties, false);
      assert.deepEqual(
        [...(schema.required as string[])].sort(),
        Object.keys(schema.properties as object).sort(),
      );
    }
    for (const item of Object.values(schema)) visit(item);
  }
  visit(CriterionAssessmentsOutputJsonSchema);
  assert.equal(CriterionAssessmentsOutputJsonSchema.type, 'object');
});
