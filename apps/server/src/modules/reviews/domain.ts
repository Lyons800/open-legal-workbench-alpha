import {
  assertContract,
  assertSourceSpan,
  type CreateReviewFindingInput,
  type RecordReviewDecisionInput,
  type ReviewCase,
  type ReviewDecision,
  type ReviewDisposition,
  type ReviewFinding,
  type ReviewInputDocument,
  type SourceSpan,
} from '@open-legal-workbench/contracts';

export type ReviewSha256 = (bytes: Uint8Array) => string;
export type ReviewErrorCode =
  | 'INVALID_INPUT_SET'
  | 'INVALID_HASH_ADAPTER'
  | 'REVISION_CONFLICT'
  | 'EVIDENCE_MISMATCH'
  | 'FINDING_MISMATCH'
  | 'DECISION_MISMATCH';

export class ReviewError extends Error {
  constructor(readonly code: ReviewErrorCode) {
    super(code);
    this.name = 'ReviewError';
  }
}

export interface CreateReviewCase {
  readonly id: string;
  readonly matterId: string;
  readonly title: string;
  readonly inputDocuments: readonly ReviewInputDocument[];
  readonly playbookText?: string;
  readonly createdBy: string;
  readonly createdAt: string;
}

export interface ReviewAuthor {
  readonly id: string;
  readonly createdBy: string;
  readonly createdAt: string;
}

const encoder = new TextEncoder();

function sortedInputs(documents: readonly ReviewInputDocument[]): ReviewInputDocument[] {
  if (documents.length < 1 || documents.length > 8) throw new ReviewError('INVALID_INPUT_SET');
  const seenDocuments = new Set<string>();
  const seenExtractions = new Set<string>();
  const inputs = documents.map((document) => {
    assertContract('review-input-document', document);
    if (
      seenDocuments.has(document.documentVersionId) ||
      seenExtractions.has(document.extractionVersionId)
    )
      throw new ReviewError('INVALID_INPUT_SET');
    seenDocuments.add(document.documentVersionId);
    seenExtractions.add(document.extractionVersionId);
    return {
      documentVersionId: document.documentVersionId,
      documentContentSha256: document.documentContentSha256,
      extractionVersionId: document.extractionVersionId,
      extractionTextSha256: document.extractionTextSha256,
    };
  });
  return inputs.sort((a, b) =>
    a.documentVersionId < b.documentVersionId
      ? -1
      : a.documentVersionId > b.documentVersionId
        ? 1
        : 0,
  );
}

/** Input order and object key insertion order do not alter the exact input identity. */
export function reviewInputSetSha256(
  documents: readonly ReviewInputDocument[],
  playbookText: string | undefined,
  sha256: ReviewSha256,
): string {
  const canonical = JSON.stringify({
    schemaVersion: 1,
    inputDocuments: sortedInputs(documents),
    playbookText: playbookText ?? null,
  });
  const digest = sha256(encoder.encode(canonical));
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new ReviewError('INVALID_HASH_ADAPTER');
  return digest;
}

function freezeReview(review: ReviewCase): ReviewCase {
  const inputDocuments = review.inputDocuments.map((document) => Object.freeze({ ...document }));
  Object.freeze(inputDocuments);
  return Object.freeze({ ...review, inputDocuments });
}

export function createReviewCase(input: CreateReviewCase, sha256: ReviewSha256): ReviewCase {
  const review: ReviewCase = {
    schemaVersion: 1,
    id: input.id,
    matterId: input.matterId,
    title: input.title.trim(),
    inputDocuments: sortedInputs(input.inputDocuments),
    ...(input.playbookText === undefined ? {} : { playbookText: input.playbookText }),
    inputSetSha256: reviewInputSetSha256(input.inputDocuments, input.playbookText, sha256),
    createdBy: input.createdBy,
    createdAt: input.createdAt,
    revision: 0,
  };
  assertContract('review-case', review);
  return freezeReview(review);
}

function nextReview(review: ReviewCase, expectedRevision: number): ReviewCase {
  assertContract('review-case', review);
  if (review.revision !== expectedRevision || review.revision === Number.MAX_SAFE_INTEGER)
    throw new ReviewError('REVISION_CONFLICT');
  // Persisted immutable bindings, current authorization and atomic CAS remain repository duties.
  return freezeReview({ ...review, revision: review.revision + 1 });
}

/** Spans must already have been resolved against their authoritative stored historical bytes. */
export function addReviewFinding(
  review: ReviewCase,
  input: CreateReviewFindingInput & ReviewAuthor,
  resolvedSpans: readonly SourceSpan[],
): { readonly review: ReviewCase; readonly finding: ReviewFinding } {
  const request: CreateReviewFindingInput = {
    title: input.title.trim(),
    details: input.details,
    spanIds: [...input.spanIds],
    expectedRevision: input.expectedRevision,
  };
  assertContract('create-review-finding-input', request);
  const next = nextReview(review, input.expectedRevision);
  const spans = new Map<string, SourceSpan>();
  for (const span of resolvedSpans) {
    assertSourceSpan(span);
    if (spans.has(span.id)) throw new ReviewError('EVIDENCE_MISMATCH');
    spans.set(span.id, span);
  }
  if (spans.size !== request.spanIds.length) throw new ReviewError('EVIDENCE_MISMATCH');
  for (const id of request.spanIds) {
    const span = spans.get(id);
    if (
      !span ||
      !review.inputDocuments.some(
        (document) =>
          document.documentVersionId === span.documentVersionId &&
          document.documentContentSha256 === span.documentContentSha256 &&
          document.extractionVersionId === span.extractionVersionId &&
          document.extractionTextSha256 === span.extractionTextSha256,
      )
    )
      throw new ReviewError('EVIDENCE_MISMATCH');
  }
  const spanIds = [...request.spanIds];
  Object.freeze(spanIds);
  const finding: ReviewFinding = {
    schemaVersion: 1,
    id: input.id,
    reviewId: review.id,
    contentVersion: 1,
    inputSetSha256: review.inputSetSha256,
    title: request.title,
    details: request.details,
    spanIds,
    createdBy: input.createdBy,
    createdAt: input.createdAt,
  };
  assertContract('review-finding', finding);
  return Object.freeze({ review: next, finding: Object.freeze(finding) });
}

export function recordReviewDecision(
  review: ReviewCase,
  finding: ReviewFinding,
  input: RecordReviewDecisionInput & ReviewAuthor,
): { readonly review: ReviewCase; readonly decision: ReviewDecision } {
  const request: RecordReviewDecisionInput = {
    expectedRevision: input.expectedRevision,
    disposition: input.disposition,
    ...(input.note === undefined ? {} : { note: input.note }),
  };
  assertContract('record-review-decision-input', request);
  assertContract('review-finding', finding);
  const next = nextReview(review, input.expectedRevision);
  if (finding.reviewId !== review.id || finding.inputSetSha256 !== review.inputSetSha256)
    throw new ReviewError('FINDING_MISMATCH');
  const decision: ReviewDecision = {
    schemaVersion: 1,
    id: input.id,
    reviewId: review.id,
    findingId: finding.id,
    findingContentVersion: finding.contentVersion,
    inputSetSha256: finding.inputSetSha256,
    disposition: request.disposition,
    ...(request.note === undefined ? {} : { note: request.note }),
    createdBy: input.createdBy,
    createdAt: input.createdAt,
    reviewRevision: next.revision,
  };
  assertContract('review-decision', decision);
  return Object.freeze({ review: next, decision: Object.freeze(decision) });
}

/** Derive state from version-bound events; unrelated findings are ignored, invalid bindings fail. */
export function currentFindingDisposition(
  finding: ReviewFinding,
  decisions: readonly ReviewDecision[],
): ReviewDisposition {
  assertContract('review-finding', finding);
  let latest: ReviewDecision | undefined;
  const seenRevisions = new Set<number>();
  for (const decision of decisions) {
    assertContract('review-decision', decision);
    if (decision.findingId !== finding.id) continue;
    if (
      decision.reviewId !== finding.reviewId ||
      decision.findingContentVersion !== finding.contentVersion ||
      decision.inputSetSha256 !== finding.inputSetSha256 ||
      seenRevisions.has(decision.reviewRevision)
    )
      throw new ReviewError('DECISION_MISMATCH');
    seenRevisions.add(decision.reviewRevision);
    if (!latest || latest.reviewRevision < decision.reviewRevision) latest = decision;
  }
  return latest?.disposition ?? 'unreviewed';
}
