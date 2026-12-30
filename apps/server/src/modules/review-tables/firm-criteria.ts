import {
  assertContract,
  type FirmCriteriaDetail,
  type FirmCriteriaVersion,
  type PublishFirmCriteriaInput,
  type PublishFirmCriteriaVersionInput,
} from '@open-legal-workbench/contracts';
import {
  canonicalReviewTableJson,
  normalizeCreateReviewCriteriaInput,
  type CanonicalDigest,
} from './domain.js';
export class FirmCriteriaError extends Error {
  constructor(readonly code: 'INVALID_FIRM_CRITERIA' | 'FIRM_CRITERIA_CONFLICT') {
    super(code);
    this.name = 'FirmCriteriaError';
  }
}
export function normalizeFirmCriteriaInput<
  T extends PublishFirmCriteriaInput | PublishFirmCriteriaVersionInput,
>(input: T): T {
  assertContract(
    'itemId' in input ? 'publish-firm-criteria-input' : 'publish-firm-criteria-version-input',
    input,
  );
  const normalized = normalizeCreateReviewCriteriaInput({
    setId: '00000000-0000-4000-8000-000000000000',
    operationId: input.operationId,
    title: input.title,
    instructions: input.instructions,
    provenance: input.provenance,
    criteria: input.criteria,
    sourceDocumentIds: [],
  });
  return {
    ...input,
    ...('itemId' in input ? { itemId: input.itemId.toLowerCase() } : {}),
    operationId: normalized.operationId,
    title: normalized.title,
    criteria: normalized.criteria,
  };
}
export function firmCriteriaVersionDigest(
  v: Omit<FirmCriteriaVersion, 'sha256'> | FirmCriteriaVersion,
  sha256: CanonicalDigest,
): string {
  return sha256(
    canonicalReviewTableJson({
      schemaVersion: v.schemaVersion,
      itemId: v.itemId,
      firmId: v.firmId,
      version: v.version,
      title: v.title,
      instructions: v.instructions,
      provenance: v.provenance,
      permissionStatement: v.permissionStatement,
      criteria: v.criteria,
      authorship: v.authorship,
      sourceDocuments: v.sourceDocuments,
    }),
  );
}
export function validateFirmCriteriaVersion(
  v: FirmCriteriaVersion,
  sha256: CanonicalDigest,
): FirmCriteriaVersion {
  assertContract('firm-criteria-version', v);
  const normalized = normalizeFirmCriteriaInput({
    itemId: v.itemId,
    operationId: v.createdBy,
    title: v.title,
    instructions: v.instructions,
    provenance: v.provenance,
    permissionStatement: v.permissionStatement,
    authorshipAttested: true,
    criteria: v.criteria,
  });
  if (
    v.title !== normalized.title ||
    canonicalReviewTableJson(v.criteria) !== canonicalReviewTableJson(normalized.criteria) ||
    v.sha256 !== firmCriteriaVersionDigest(v, sha256)
  )
    throw new FirmCriteriaError('INVALID_FIRM_CRITERIA');
  return v;
}
export function createFirmCriteriaVersion(
  input: PublishFirmCriteriaInput | PublishFirmCriteriaVersionInput,
  context: {
    itemId: string;
    firmId: string;
    version: number;
    principalId: string;
    createdAt: string;
    sha256: CanonicalDigest;
  },
): FirmCriteriaVersion {
  const authored = normalizeFirmCriteriaInput(input);
  const version = {
    schemaVersion: 1 as const,
    itemId: context.itemId,
    firmId: context.firmId,
    version: context.version,
    title: authored.title,
    instructions: authored.instructions,
    provenance: authored.provenance,
    permissionStatement: authored.permissionStatement,
    criteria: authored.criteria,
    authorship: 'independently-authored-source-free' as const,
    sourceDocuments: [],
    createdBy: context.principalId,
    createdAt: context.createdAt,
  };
  return validateFirmCriteriaVersion(
    { ...version, sha256: firmCriteriaVersionDigest(version, context.sha256) },
    context.sha256,
  );
}
export function validateFirmCriteriaDetail(
  detail: FirmCriteriaDetail,
  sha256: CanonicalDigest,
): FirmCriteriaDetail {
  assertContract('firm-criteria-detail', detail);
  if (detail.history.length !== detail.item.revision)
    throw new FirmCriteriaError('INVALID_FIRM_CRITERIA');
  const states = new Map<number, FirmCriteriaDetail['publications'][number]>();
  let born = 0;
  let previousTime = Date.parse(detail.item.createdAt);
  for (const [index, version] of detail.versions.entries()) {
    validateFirmCriteriaVersion(version, sha256);
    if (
      version.itemId !== detail.item.id ||
      version.firmId !== detail.item.firmId ||
      version.version !== index + 1
    )
      throw new FirmCriteriaError('INVALID_FIRM_CRITERIA');
  }
  for (const [index, event] of detail.history.entries()) {
    const version = detail.versions[event.version - 1];
    const prior = states.get(event.version);
    if (
      !version ||
      event.revision !== index + 1 ||
      event.sha256 !== version.sha256 ||
      Date.parse(event.createdAt) < previousTime ||
      (event.status === 'published'
        ? !!prior ||
          event.note !== '' ||
          event.version !== ++born ||
          event.createdBy !== version.createdBy ||
          event.createdAt !== version.createdAt
        : !prior || prior.status !== 'published' || !event.note.trim())
    )
      throw new FirmCriteriaError('INVALID_FIRM_CRITERIA');
    states.set(event.version, event);
    previousTime = Date.parse(event.createdAt);
  }
  if (
    born !== detail.versions.length ||
    canonicalReviewTableJson([...states.values()].sort((a, b) => a.version - b.version)) !==
      canonicalReviewTableJson(detail.publications) ||
    detail.versions[0]!.createdBy !== detail.item.createdBy ||
    detail.versions[0]!.createdAt !== detail.item.createdAt
  )
    throw new FirmCriteriaError('INVALID_FIRM_CRITERIA');
  return detail;
}
