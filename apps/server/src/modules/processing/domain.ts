/** A configured processor's identity includes every non-secret processing parameter. */
export interface ProcessingProfileIdentity {
  readonly profileId: string;
  readonly configurationSha256: string;
}

/** Authoritative current state loaded by the application, never asserted by a client. */
export interface ProcessingAuthorizationSnapshot {
  readonly policyRevision: number | null;
  readonly principalActive: boolean;
  readonly firmActive: boolean;
  readonly matterAccess: boolean;
  readonly profileApproved: boolean;
  readonly matterApproved: boolean;
  readonly inputs: readonly {
    readonly documentVersionId: string;
    readonly readAllowed: boolean;
    readonly processingApproved: boolean;
  }[];
}

export type ProcessingDenialReason =
  | 'invalid-snapshot'
  | 'principal-inactive'
  | 'firm-inactive'
  | 'matter-access-denied'
  | 'profile-not-approved'
  | 'matter-not-approved'
  | 'source-read-denied'
  | 'source-processing-not-approved';

export type ProcessingAuthorizationDecision =
  | { readonly allowed: true; readonly policyRevision: number }
  | { readonly allowed: false; readonly reason: ProcessingDenialReason };

const denied = (reason: ProcessingDenialReason): ProcessingAuthorizationDecision =>
  Object.freeze({ allowed: false, reason });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const sourceId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Reading and processing are independent grants; every contributing input remains required. */
export function authorizeProcessing(
  snapshot: ProcessingAuthorizationSnapshot,
): ProcessingAuthorizationDecision {
  const value: unknown = snapshot;
  if (
    !isRecord(value) ||
    typeof value.policyRevision !== 'number' ||
    !Number.isSafeInteger(value.policyRevision) ||
    value.policyRevision < 0 ||
    ![
      value.principalActive,
      value.firmActive,
      value.matterAccess,
      value.profileApproved,
      value.matterApproved,
    ].every((flag) => typeof flag === 'boolean') ||
    !Array.isArray(value.inputs) ||
    value.inputs.length === 0 ||
    value.inputs.length > 8
  )
    return denied('invalid-snapshot');

  const seen = new Set<string>();
  for (const input of value.inputs as unknown[]) {
    if (
      !isRecord(input) ||
      typeof input.documentVersionId !== 'string' ||
      !sourceId.test(input.documentVersionId) ||
      seen.has(input.documentVersionId) ||
      typeof input.readAllowed !== 'boolean' ||
      typeof input.processingApproved !== 'boolean'
    )
      return denied('invalid-snapshot');
    seen.add(input.documentVersionId);
  }

  if (!value.principalActive) return denied('principal-inactive');
  if (!value.firmActive) return denied('firm-inactive');
  if (!value.matterAccess) return denied('matter-access-denied');
  if (!value.profileApproved) return denied('profile-not-approved');
  if (!value.matterApproved) return denied('matter-not-approved');
  for (const input of snapshot.inputs) {
    if (!input.readAllowed) return denied('source-read-denied');
    if (!input.processingApproved) return denied('source-processing-not-approved');
  }
  return Object.freeze({ allowed: true, policyRevision: value.policyRevision });
}
