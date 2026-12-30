import {
  assertContract,
  assertSourceSpan,
  type ReviewCase,
  type ReviewFinding,
  type SourceSpan,
  type EditProposal,
  type EditProposalVersion,
  type EditProposalDecision,
  type EditProposalDisposition,
  type CreateEditProposalInput,
  type ReviseEditProposalInput,
  type RecordEditProposalDecisionInput,
} from '@open-legal-workbench/contracts';
import { ReviewError, type ReviewAuthor, type ReviewSha256 } from './domain.js';

export type EditProposalErrorCode =
  | 'INVALID_PROPOSAL_TEXT'
  | 'PROPOSAL_NO_CHANGE'
  | 'PROPOSAL_TARGET_MISMATCH'
  | 'PROPOSAL_VERSION_CONFLICT'
  | 'PROPOSAL_OPERATION_CONFLICT'
  | 'PROPOSAL_LIMIT';
export class EditProposalError extends Error {
  constructor(readonly code: EditProposalErrorCode) {
    super(code);
    this.name = 'EditProposalError';
  }
}
const encoder = new TextEncoder();
function textBytes(value: string, maximum: number): Uint8Array {
  // UTF-8 encoding must never repair unpaired UTF-16 surrogates or normalize the author's text.
  for (let index = 0; index < value.length; index++) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(++index);
      if (!(next >= 0xdc00 && next <= 0xdfff)) throw new EditProposalError('INVALID_PROPOSAL_TEXT');
    } else if (unit >= 0xdc00 && unit <= 0xdfff)
      throw new EditProposalError('INVALID_PROPOSAL_TEXT');
  }
  const bytes = encoder.encode(value);
  // PostgreSQL text/jsonb cannot preserve U+0000; refuse it before persistence.
  if (value.includes('\u0000') || bytes.length > maximum)
    throw new EditProposalError('INVALID_PROPOSAL_TEXT');
  return bytes;
}
function advance(review: ReviewCase, expected: number): ReviewCase {
  assertContract('review-case', review);
  if (review.revision !== expected || review.revision === Number.MAX_SAFE_INTEGER)
    throw new ReviewError('REVISION_CONFLICT');
  return Object.freeze({ ...review, revision: review.revision + 1 });
}
function content(
  target: SourceSpan,
  replacementText: string,
  rationale: string,
  sha256: ReviewSha256,
): string {
  const bytes = textBytes(replacementText, 48_000);
  textBytes(rationale, 16_000);
  if (replacementText === target.quote) throw new EditProposalError('PROPOSAL_NO_CHANGE');
  const digest = sha256(bytes);
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new ReviewError('INVALID_HASH_ADAPTER');
  return digest;
}
function binding(review: ReviewCase, proposal: EditProposal): void {
  assertContract('edit-proposal', proposal);
  if (
    proposal.reviewId !== review.id ||
    proposal.inputSetSha256 !== review.inputSetSha256 ||
    !review.inputDocuments.some(
      (input) =>
        input.documentVersionId === proposal.target.documentVersionId &&
        input.documentContentSha256 === proposal.target.documentContentSha256 &&
        input.extractionVersionId === proposal.target.extractionVersionId &&
        input.extractionTextSha256 === proposal.target.extractionTextSha256,
    )
  )
    throw new EditProposalError('PROPOSAL_TARGET_MISMATCH');
}
function version(
  review: ReviewCase,
  proposal: EditProposal,
  contentVersion: number,
  input: { replacementText: string; rationale: string } & ReviewAuthor,
  sha256: ReviewSha256,
): EditProposalVersion {
  const result: EditProposalVersion = {
    schemaVersion: 1,
    id: input.id,
    proposalId: proposal.id,
    reviewId: review.id,
    inputSetSha256: review.inputSetSha256,
    contentVersion,
    replacementText: input.replacementText,
    replacementSha256: content(proposal.target, input.replacementText, input.rationale, sha256),
    rationale: input.rationale,
    createdBy: input.createdBy,
    createdAt: input.createdAt,
    reviewRevision: review.revision,
  };
  assertContract('edit-proposal-version', result);
  return Object.freeze(result);
}
export function createEditProposal(
  review: ReviewCase,
  finding: ReviewFinding,
  span: SourceSpan,
  input: CreateEditProposalInput & ReviewAuthor & { versionId: string },
  sha256: ReviewSha256,
) {
  assertContract('create-edit-proposal-input', {
    operationId: input.operationId,
    expectedRevision: input.expectedRevision,
    findingId: input.findingId,
    spanId: input.spanId,
    replacementText: input.replacementText,
    rationale: input.rationale,
  });
  assertContract('review-finding', finding);
  assertSourceSpan(span);
  if (
    finding.id !== input.findingId ||
    finding.reviewId !== review.id ||
    finding.inputSetSha256 !== review.inputSetSha256 ||
    !finding.spanIds.includes(span.id) ||
    span.id !== input.spanId
  )
    throw new EditProposalError('PROPOSAL_TARGET_MISMATCH');
  const next = advance(review, input.expectedRevision);
  const proposal: EditProposal = {
    schemaVersion: 1,
    id: input.id,
    reviewId: review.id,
    findingId: finding.id,
    findingContentVersion: finding.contentVersion,
    inputSetSha256: review.inputSetSha256,
    target: Object.freeze({ ...span }),
    createdBy: input.createdBy,
    createdAt: input.createdAt,
    reviewRevision: next.revision,
  };
  binding(review, proposal);
  return Object.freeze({
    review: next,
    proposal: Object.freeze(proposal),
    version: version(next, proposal, 1, { ...input, id: input.versionId }, sha256),
  });
}
export function reviseEditProposal(
  review: ReviewCase,
  proposal: EditProposal,
  current: EditProposalVersion,
  input: ReviseEditProposalInput & ReviewAuthor,
  sha256: ReviewSha256,
) {
  assertContract('revise-edit-proposal-input', {
    operationId: input.operationId,
    expectedRevision: input.expectedRevision,
    expectedContentVersion: input.expectedContentVersion,
    replacementText: input.replacementText,
    rationale: input.rationale,
  });
  binding(review, proposal);
  assertContract('edit-proposal-version', current);
  if (
    current.proposalId !== proposal.id ||
    current.reviewId !== review.id ||
    current.inputSetSha256 !== review.inputSetSha256 ||
    current.contentVersion !== input.expectedContentVersion
  )
    throw new EditProposalError('PROPOSAL_VERSION_CONFLICT');
  if (current.replacementText === input.replacementText && current.rationale === input.rationale)
    throw new EditProposalError('PROPOSAL_NO_CHANGE');
  const next = advance(review, input.expectedRevision);
  return Object.freeze({
    review: next,
    version: version(next, proposal, current.contentVersion + 1, input, sha256),
  });
}
export function decideEditProposal(
  review: ReviewCase,
  proposal: EditProposal,
  current: EditProposalVersion,
  input: RecordEditProposalDecisionInput & ReviewAuthor,
) {
  assertContract('record-edit-proposal-decision-input', {
    operationId: input.operationId,
    expectedRevision: input.expectedRevision,
    proposalContentVersion: input.proposalContentVersion,
    disposition: input.disposition,
    ...(input.note === undefined ? {} : { note: input.note }),
  });
  binding(review, proposal);
  assertContract('edit-proposal-version', current);
  if (
    current.proposalId !== proposal.id ||
    current.reviewId !== review.id ||
    current.inputSetSha256 !== review.inputSetSha256 ||
    current.contentVersion !== input.proposalContentVersion
  )
    throw new EditProposalError('PROPOSAL_VERSION_CONFLICT');
  if (input.note !== undefined) textBytes(input.note, 8_000);
  const next = advance(review, input.expectedRevision);
  const decision: EditProposalDecision = {
    schemaVersion: 1,
    id: input.id,
    proposalId: proposal.id,
    reviewId: review.id,
    inputSetSha256: review.inputSetSha256,
    proposalContentVersion: current.contentVersion,
    disposition: input.disposition,
    ...(input.note === undefined ? {} : { note: input.note }),
    createdBy: input.createdBy,
    createdAt: input.createdAt,
    reviewRevision: next.revision,
  };
  assertContract('edit-proposal-decision', decision);
  return Object.freeze({ review: next, decision: Object.freeze(decision) });
}
export function currentEditProposalDisposition(
  current: EditProposalVersion,
  decisions: readonly EditProposalDecision[],
): EditProposalDisposition {
  assertContract('edit-proposal-version', current);
  let latest: EditProposalDecision | undefined;
  const revisions = new Set<number>();
  for (const decision of decisions) {
    assertContract('edit-proposal-decision', decision);
    if (decision.proposalId !== current.proposalId) continue;
    if (
      decision.reviewId !== current.reviewId ||
      decision.inputSetSha256 !== current.inputSetSha256 ||
      revisions.has(decision.reviewRevision)
    )
      throw new EditProposalError('PROPOSAL_TARGET_MISMATCH');
    revisions.add(decision.reviewRevision);
    if (
      decision.proposalContentVersion === current.contentVersion &&
      (!latest || decision.reviewRevision > latest.reviewRevision)
    )
      latest = decision;
  }
  return latest?.disposition ?? 'unreviewed';
}
