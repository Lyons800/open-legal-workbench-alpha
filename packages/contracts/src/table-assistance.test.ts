import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import {
  parseContract,
  CriterionAssessmentsOutputJsonSchema,
  TableAssistanceOutputJsonSchema,
} from './index.js';
import { parseContract as browserParse } from './browser.js';

// Owned synthetic protocol fixtures; no live processor output.
const id = '30000000-0000-4000-8000-000000000001';
const citation = { segmentId: 'seg-' + 'a'.repeat(64), quote: 'Owned clause 👩🏽‍⚖️.' };
const suggested = {
  schemaVersion: 1,
  outcome: 'suggested',
  value: { type: 'boolean', boolean: false },
  explanation: 'Owned observation.',
  limitations: [],
  citations: [citation],
};
const parseBoth = (value: unknown) => {
  parseContract('table-assistance-output', value);
  browserParse('table-assistance-output', value);
};
test('table assistance false, non-BMP quotations and real date values agree under compiled and CSP-safe interpreters', () => {
  parseBoth(suggested);
  parseBoth({ ...suggested, value: { type: 'date', date: '2024-02-29' } });
  for (const date of ['2025-02-29', '2026-13-01', '2026-01-32', '2026-1-01'])
    for (const parse of [parseContract, browserParse])
      assert.throws(() =>
        parse('table-assistance-output', { ...suggested, value: { type: 'date', date } }),
      );
});
test('suggestions need citations and a typed value; unassessed never implies false or legal absence', () => {
  for (const reason of ['insufficient-evidence', 'not-found'])
    parseBoth({
      schemaVersion: 1,
      outcome: 'unassessed',
      reason,
      value: null,
      explanation: 'No supported conclusion.',
      limitations: [],
      citations: [],
    });
  for (const value of [
    { ...suggested, citations: [] },
    { ...suggested, value: null },
    { ...suggested, unknown: 'extra' },
    { ...suggested, value: { type: 'boolean', boolean: 'false' } },
    { ...suggested, citations: [{ ...citation, startByte: 0 }] },
    { ...suggested, explanation: '\ud800' },
    { ...suggested, explanation: '\u0000' },
  ])
    for (const parse of [parseContract, browserParse])
      assert.throws(() => parse('table-assistance-output', value));
});
test('additive enqueue cannot carry tools, hidden source context or old review-case fields', () => {
  const input = {
    runId: id,
    operationId: id,
    profileId: 'owned',
    configurationSha256: 'a'.repeat(64),
    expectedCellRevision: 0,
  };
  parseContract('create-table-assistance-input', input);
  browserParse('create-table-assistance-input', input);
  for (const extra of [
    { reviewId: id },
    { normalizedText: 'client supplied' },
    { tools: [] },
    { expectedCellRevision: 101 },
    { profileId: '../profile' },
    { configurationSha256: 'changed' },
  ])
    for (const parse of [parseContract, browserParse])
      assert.throws(() => parse('create-table-assistance-input', { ...input, ...extra }));
});

test('preflight is a closed current declaration with no credential or destination fields', () => {
  const current = {
    tableId: id,
    rowDocumentVersionId: id,
    criterionId: id,
    expectedCellRevision: 0,
    executionEnabled: false,
    profiles: [],
  };
  for (const parse of [parseContract, browserParse]) {
    parse('table-assistance-preflight', current);
    assert.throws(() =>
      parse('table-assistance-preflight', { ...current, credential: 'forbidden' }),
    );
    assert.throws(() =>
      parse('create-table-assistance-input', {
        runId: id,
        operationId: id,
        profileId: 'owned',
        expectedCellRevision: 0,
      }),
    );
  }
});

test('provider projection preserves the existing assessment bytes and closed typed assistance union', () => {
  // Frozen from the published pre-extraction converter at main edb4714; old request bytes stay stable.
  assert.equal(
    createHash('sha256').update(JSON.stringify(CriterionAssessmentsOutputJsonSchema)).digest('hex'),
    'e222cfa28ac51a8f37a0a713554a277af5cfd86f3f3d2863582d1c85e552f7c4',
  );
  const schema = TableAssistanceOutputJsonSchema;
  assert.equal(schema['type'], 'object');
  assert.equal(schema['additionalProperties'], false);
  assert.deepEqual(schema['required'], ['answer']);
  const properties = schema['properties'] as Record<string, unknown>;
  const answer = properties['answer'] as Record<string, unknown>;
  const branches = answer['anyOf'] as Record<string, unknown>[];
  assert.equal(branches.length, 2);
  for (const branch of branches) {
    assert.equal(branch['additionalProperties'], false);
    const fields = branch['properties'] as Record<string, unknown>;
    assert.deepEqual(new Set(branch['required'] as string[]), new Set(Object.keys(fields)));
    const outcome = fields['outcome'] as Record<string, unknown>;
    assert.ok(Array.isArray(outcome['enum']));
  }
  function inspect(value: unknown): void {
    if (Array.isArray(value)) {
      for (const child of value) inspect(child);
      return;
    }
    if (value !== null && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        assert.ok(
          ![
            '$id',
            '$schema',
            'format',
            'pattern',
            'minLength',
            'maxLength',
            'minItems',
            'maxItems',
            'uniqueItems',
            'const',
          ].includes(key),
        );
        inspect(child);
      }
    }
  }
  inspect(schema);
  assert.ok(Object.isFrozen(schema));
  assert.ok(Object.isFrozen(properties));
});

test('human assistance save is exact-bound and cannot supply citations, decisions or attribution', () => {
  const input = {
    operationId: id,
    resultId: id,
    resultContentSha256: 'a'.repeat(64),
    expectedCellRevision: 0,
    value: { type: 'boolean', boolean: false },
    rationale: 'Owned human observation.',
  };
  for (const parse of [parseContract, browserParse]) {
    parse('save-table-assistance-input', input);
    parse('save-table-assistance-input', { ...input, value: { type: 'date', date: '2024-02-29' } });
    for (const extra of [
      { spanIds: [id] },
      { spans: [] },
      { disposition: 'accepted' },
      { savedBy: id },
      { resultContentSha256: 'wrong' },
      { value: { type: 'boolean', boolean: 'false' } },
      { value: { type: 'date', date: '2025-02-29' } },
      { rationale: '' },
      { rationale: '\ud800' },
      { expectedCellRevision: 101 },
    ])
      assert.throws(() => parse('save-table-assistance-input', { ...input, ...extra }));
  }
});
