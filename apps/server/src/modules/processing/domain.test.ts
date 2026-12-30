import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  authorizeProcessing,
  type ProcessingAuthorizationSnapshot,
  type ProcessingDenialReason,
} from './index.js';

const firstId = '10000000-0000-4000-8000-000000000001';
const secondId = '10000000-0000-4000-8000-000000000002';
const snapshot = (
  overrides: Partial<ProcessingAuthorizationSnapshot> = {},
): ProcessingAuthorizationSnapshot => ({
  policyRevision: 4,
  principalActive: true,
  firmActive: true,
  matterAccess: true,
  profileApproved: true,
  matterApproved: true,
  inputs: [
    { documentVersionId: firstId, readAllowed: true, processingApproved: true },
    { documentVersionId: secondId, readAllowed: true, processingApproved: true },
  ],
  ...overrides,
});
const invalid = (value: unknown) => authorizeProcessing(value as ProcessingAuthorizationSnapshot);

test('processing requires all independent grants and returns the exact policy revision', () => {
  for (const policyRevision of [0, 4, Number.MAX_SAFE_INTEGER]) {
    const decision = authorizeProcessing(snapshot({ policyRevision }));
    assert.deepEqual(decision, { allowed: true, policyRevision });
    assert.equal(Object.isFrozen(decision), true);
  }
});

test('principal, firm, reading, processor and matter processing approval are independent', () => {
  const cases = [
    ['principalActive', 'principal-inactive'],
    ['firmActive', 'firm-inactive'],
    ['matterAccess', 'matter-access-denied'],
    ['profileApproved', 'profile-not-approved'],
    ['matterApproved', 'matter-not-approved'],
  ] as const satisfies readonly (readonly [
    keyof ProcessingAuthorizationSnapshot,
    ProcessingDenialReason,
  ])[];
  for (const [field, reason] of cases) {
    const decision = authorizeProcessing(snapshot({ [field]: false }));
    assert.deepEqual(decision, { allowed: false, reason }, field);
    assert.equal(Object.isFrozen(decision), true);
  }
});

test('an unquoted contributing input still needs current read and processing grants', () => {
  for (const reversed of [false, true]) {
    for (const [field, reason] of [
      ['readAllowed', 'source-read-denied'],
      ['processingApproved', 'source-processing-not-approved'],
    ] as const) {
      const inputs = snapshot().inputs.map((input) =>
        input.documentVersionId === secondId ? { ...input, [field]: false } : input,
      );
      assert.deepEqual(
        authorizeProcessing(snapshot({ inputs: reversed ? inputs.toReversed() : inputs })),
        { allowed: false, reason },
      );
    }
  }
});

test('missing or imprecise policy revisions never authorize processing', () => {
  for (const policyRevision of [
    null,
    undefined,
    -1,
    1.5,
    Number.MAX_SAFE_INTEGER + 1,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    '4',
  ])
    assert.deepEqual(invalid({ ...snapshot(), policyRevision }), {
      allowed: false,
      reason: 'invalid-snapshot',
    });
});

test('snapshot and per-source grants require actual booleans, including otherwise denied work', () => {
  for (const flag of [undefined, null, 0, 1, 'true', 'false', {}, []]) {
    for (const field of [
      'principalActive',
      'firmActive',
      'matterAccess',
      'profileApproved',
      'matterApproved',
    ])
      assert.deepEqual(invalid({ ...snapshot(), [field]: flag }), {
        allowed: false,
        reason: 'invalid-snapshot',
      });
    for (const field of ['readAllowed', 'processingApproved'])
      assert.deepEqual(
        invalid({
          ...snapshot(),
          principalActive: false,
          inputs: [
            {
              documentVersionId: firstId,
              readAllowed: true,
              processingApproved: true,
              [field]: flag,
            },
          ],
        }),
        { allowed: false, reason: 'invalid-snapshot' },
      );
  }
});

test('empty, duplicate, malformed and excessive input lineages fail closed', () => {
  const first = snapshot().inputs[0];
  assert.ok(first);
  const nine = Array.from({ length: 9 }, (_, index) => ({
    ...first,
    documentVersionId: `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
  }));
  for (const inputs of [
    [],
    [first, first],
    [{ ...first, documentVersionId: '' }],
    [{ ...first, documentVersionId: 'source-a' }],
    [{ ...first, documentVersionId: '10000000-0000-4000-8000-00000000000A' }],
    [null],
    [undefined],
    [first, {}],
    nine,
    new Array<unknown>(1),
    null,
    {},
  ])
    assert.deepEqual(invalid({ ...snapshot(), inputs }), {
      allowed: false,
      reason: 'invalid-snapshot',
    });
  assert.equal(authorizeProcessing(snapshot({ inputs: nine.slice(0, 8) })).allowed, true);
  for (const value of [undefined, null, [], {}, false, 'snapshot'])
    assert.deepEqual(invalid(value), { allowed: false, reason: 'invalid-snapshot' });
});

test('decisions do not mutate the supplied immutable authority snapshot', () => {
  const inputs = Object.freeze(snapshot().inputs.map((input) => Object.freeze({ ...input })));
  const authority = Object.freeze(snapshot({ inputs }));
  const before = JSON.stringify(authority);
  assert.equal(authorizeProcessing(authority).allowed, true);
  assert.equal(JSON.stringify(authority), before);
});
