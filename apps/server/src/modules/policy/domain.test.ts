import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  approvalMatches,
  authorize,
  type Approval,
  type ApprovalScope,
  type AuthorizationContext,
  type SourceGrant,
} from './domain.js';

const grant: SourceGrant = {
  sourceId: 'source-a',
  documentVersionId: 'version-a',
  firmId: 'firm-a',
  subjectId: 'lawyer-a',
  policyEpoch: 'epoch-2',
  status: 'granted',
  actions: ['read', 'analyze', 'export'],
  validUntilMs: 200,
};

function context(overrides: Partial<AuthorizationContext> = {}): AuthorizationContext {
  return {
    principal: { id: 'lawyer-a', firmId: 'firm-a' },
    matter: { id: 'matter-a', firmId: 'firm-a' },
    policyEpoch: 'epoch-2',
    matterActions: ['read', 'analyze', 'export'],
    explicitDeny: false,
    dependencies: [{ sourceId: 'source-a', documentVersionId: 'version-a' }],
    grants: [grant],
    nowMs: 100,
    ...overrides,
  };
}

test('authorization intersects matter access and every contributing source', () => {
  assert.deepEqual(authorize('export', context()), { allowed: true });
  const dependencies = [
    { sourceId: 'source-a', documentVersionId: 'version-a' },
    { sourceId: 'restricted-source', documentVersionId: 'restricted-version' },
  ];
  assert.deepEqual(authorize('export', context({ dependencies })), {
    allowed: false,
    reason: 'missing-source-grant',
  });
});

test('firm, actor and immutable version identity cannot be substituted', () => {
  assert.equal(
    authorize('read', context({ matter: { id: 'matter-a', firmId: 'firm-b' } })).allowed,
    false,
  );
  for (const replacement of [
    { ...grant, subjectId: 'other-lawyer' },
    { ...grant, firmId: 'other-firm' },
    { ...grant, documentVersionId: 'other-version' },
  ]) {
    assert.equal(authorize('read', context({ grants: [replacement] })).allowed, false);
  }
});

test('denials, missing actions, unknown access and conflicting snapshots fail closed', () => {
  const contexts = [
    context({ explicitDeny: true }),
    context({ matterActions: ['read'] }),
    context({ grants: [{ ...grant, actions: ['read'] }] }),
    context({ grants: [{ ...grant, status: 'unknown' }] }),
    context({ grants: [{ ...grant, status: 'denied' }] }),
    context({ grants: [grant, { ...grant, status: 'denied' }] }),
  ];
  for (const candidate of contexts) assert.equal(authorize('export', candidate).allowed, false);
});

test('expiry, revocation epochs and invalid clocks cannot authorize cached access', () => {
  for (const candidate of [
    context({ nowMs: 200 }),
    context({ policyEpoch: 'epoch-3' }),
    context({ nowMs: Number.NaN }),
    context({ nowMs: -1 }),
    context({ grants: [{ ...grant, validUntilMs: Number.POSITIVE_INFINITY }] }),
  ]) {
    assert.equal(authorize('read', candidate).allowed, false);
  }
});

test('every source remains required regardless of dependency order', () => {
  const second: SourceGrant = { ...grant, sourceId: 'source-b', documentVersionId: 'version-b' };
  const dependencies = [grant, second].map(({ sourceId, documentVersionId }) => ({
    sourceId,
    documentVersionId,
  }));
  for (const ordered of [dependencies, [...dependencies].reverse()]) {
    assert.equal(
      authorize('read', context({ dependencies: ordered, grants: [grant, second] })).allowed,
      true,
    );
    for (const restricted of [
      { ...second, status: 'denied' } as const,
      { ...second, validUntilMs: 100 },
      { ...second, policyEpoch: 'revoked' },
    ]) {
      assert.equal(
        authorize('read', context({ dependencies: ordered, grants: [grant, restricted] })).allowed,
        false,
      );
    }
  }
});

test('source-free work still requires matter authorization', () => {
  // Only the application can establish that lineage is empty; this is not client asserted.
  assert.equal(authorize('read', context({ dependencies: [], grants: [] })).allowed, true);
  assert.equal(
    authorize('read', context({ dependencies: [], grants: [], matterActions: [] })).allowed,
    false,
  );
});

const scope: ApprovalScope = {
  firmId: 'firm-a',
  matterId: 'matter-a',
  subjectId: 'lawyer-a',
  artifactVersionId: 'artifact-v1',
  artifactSha256: 'a'.repeat(64),
  inputSetSha256: 'b'.repeat(64),
  action: 'export',
  parametersSha256: 'c'.repeat(64),
  policyEpoch: 'epoch-2',
};
const approval: Approval = { reviewerId: 'partner-a', scope, validUntilMs: 200 };

test('approval binds every material input and expires at its deadline', () => {
  assert.equal(approvalMatches(approval, scope, 100), true);
  assert.equal(approvalMatches(approval, scope, 200), false);
  for (const field of Object.keys(scope) as (keyof ApprovalScope)[]) {
    const changed = { ...scope, [field]: 'different' };
    assert.equal(approvalMatches(approval, changed, 100), false, field);
  }
});

test('an earlier approval cannot override subsequently revoked access', () => {
  assert.equal(approvalMatches(approval, scope, 100), true);
  assert.equal(authorize('export', context({ explicitDeny: true })).allowed, false);
});

test('matching malformed approval fields do not constitute approval', () => {
  const malformedScopes = [
    { ...scope, artifactSha256: 'not-a-digest' },
    { ...scope, inputSetSha256: 'f'.repeat(63) },
    { ...scope, parametersSha256: 'F'.repeat(64) },
    { ...scope, artifactVersionId: '' },
    { ...scope, action: 'unrecognized-action' } as unknown as ApprovalScope,
    { ...scope, subjectId: undefined } as unknown as ApprovalScope,
  ];
  for (const malformed of malformedScopes) {
    assert.equal(approvalMatches({ ...approval, scope: malformed }, malformed, 100), false);
  }
  assert.equal(approvalMatches({ ...approval, reviewerId: '' }, scope, 100), false);
});
