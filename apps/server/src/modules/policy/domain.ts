/** Decisions over authoritative snapshots; this module does not authenticate users. */
export type Action = 'read' | 'analyze' | 'propose-edit' | 'approve' | 'export';

export interface SourceDependency {
  readonly sourceId: string;
  readonly documentVersionId: string;
}

export interface SourceGrant extends SourceDependency {
  readonly firmId: string;
  readonly subjectId: string;
  readonly policyEpoch: string;
  readonly status: 'granted' | 'denied' | 'unknown';
  readonly actions: readonly Action[];
  readonly validUntilMs: number;
}

export interface AuthorizationContext {
  readonly principal: { readonly id: string; readonly firmId: string };
  readonly matter: { readonly id: string; readonly firmId: string };
  readonly policyEpoch: string;
  readonly matterActions: readonly Action[];
  readonly explicitDeny: boolean;
  /** Complete transitive lineage, loaded by the application, never client asserted. */
  readonly dependencies: readonly SourceDependency[];
  readonly grants: readonly SourceGrant[];
  readonly nowMs: number;
}

type Denial =
  | 'invalid-context'
  | 'firm-mismatch'
  | 'explicit-deny'
  | 'matter-action-denied'
  | 'missing-source-grant'
  | 'ambiguous-source-grant'
  | 'source-action-denied'
  | 'source-grant-stale';

export type AuthorizationDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly reason: Denial };

const denied = (reason: Denial): AuthorizationDecision => Object.freeze({ allowed: false, reason });

export function authorize(action: Action, context: AuthorizationContext): AuthorizationDecision {
  if (
    !Number.isSafeInteger(context.nowMs) ||
    context.nowMs < 0 ||
    context.policyEpoch.length === 0 ||
    context.principal.id.length === 0 ||
    context.matter.id.length === 0 ||
    context.principal.firmId.length === 0
  ) {
    return denied('invalid-context');
  }
  if (context.principal.firmId !== context.matter.firmId) return denied('firm-mismatch');
  if (context.explicitDeny) return denied('explicit-deny');
  if (!context.matterActions.includes(action)) return denied('matter-action-denied');

  for (const dependency of context.dependencies) {
    if (!dependency.sourceId || !dependency.documentVersionId) return denied('invalid-context');
    const matches = context.grants.filter(
      (grant) =>
        grant.sourceId === dependency.sourceId &&
        grant.documentVersionId === dependency.documentVersionId &&
        grant.subjectId === context.principal.id &&
        grant.firmId === context.principal.firmId,
    );
    if (matches.length === 0) return denied('missing-source-grant');
    if (matches.length !== 1) return denied('ambiguous-source-grant');
    const grant = matches[0];
    if (!grant) return denied('missing-source-grant');
    if (grant.status !== 'granted' || !grant.actions.includes(action)) {
      return denied('source-action-denied');
    }
    if (
      grant.policyEpoch !== context.policyEpoch ||
      !Number.isSafeInteger(grant.validUntilMs) ||
      grant.validUntilMs <= context.nowMs
    ) {
      return denied('source-grant-stale');
    }
  }
  return Object.freeze({ allowed: true });
}

/** Hashes refer to canonical serialized inputs produced by the application layer. */
export interface ApprovalScope {
  readonly firmId: string;
  readonly matterId: string;
  readonly subjectId: string;
  readonly artifactVersionId: string;
  readonly artifactSha256: string;
  readonly inputSetSha256: string;
  readonly action: Action;
  readonly parametersSha256: string;
  readonly policyEpoch: string;
}

export interface Approval {
  readonly reviewerId: string;
  readonly scope: ApprovalScope;
  readonly validUntilMs: number;
}

const scopeFields = [
  'firmId',
  'matterId',
  'subjectId',
  'artifactVersionId',
  'artifactSha256',
  'inputSetSha256',
  'action',
  'parametersSha256',
  'policyEpoch',
] as const satisfies readonly (keyof ApprovalScope)[];

/** A matching approval is necessary, but never replaces current authorization. */
export function approvalMatches(
  approval: Approval,
  expected: ApprovalScope,
  nowMs: number,
): boolean {
  if (
    typeof approval.reviewerId !== 'string' ||
    approval.reviewerId.length === 0 ||
    !Number.isSafeInteger(nowMs) ||
    nowMs < 0 ||
    !Number.isSafeInteger(approval.validUntilMs) ||
    approval.validUntilMs <= nowMs
  ) {
    return false;
  }
  if (
    !scopeFields.every(
      (field) =>
        typeof expected[field] === 'string' &&
        expected[field].length > 0 &&
        approval.scope[field] === expected[field],
    )
  ) {
    return false;
  }
  if (!['read', 'analyze', 'propose-edit', 'approve', 'export'].includes(expected.action))
    return false;
  return [expected.artifactSha256, expected.inputSetSha256, expected.parametersSha256].every(
    (digest) => /^[a-f0-9]{64}$/.test(digest),
  );
}
