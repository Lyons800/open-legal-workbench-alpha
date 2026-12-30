import { createHash } from 'node:crypto';
import { assertContract, type ReviewCase } from '@open-legal-workbench/contracts';
import { reviewInputSetSha256, ReviewError } from '../../modules/reviews/index.js';

export interface ReviewCaseRow {
  id: string;
  matter_id: string;
  firm_id: string;
  created_by: string;
  input_set_sha256: string;
  revision: string;
  metadata: unknown;
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** Shared by the review repository and the bounded home projection after source authorization. */
export function readReviewCase(row: ReviewCaseRow): ReviewCase {
  const review = row.metadata;
  assertContract('review-case', review);
  if (
    review.id !== row.id ||
    review.matterId !== row.matter_id ||
    review.createdBy !== row.created_by ||
    review.revision !== Number(row.revision) ||
    review.inputSetSha256 !== row.input_set_sha256 ||
    reviewInputSetSha256(review.inputDocuments, review.playbookText, sha256) !==
      review.inputSetSha256
  )
    throw new ReviewError('INVALID_INPUT_SET');
  const inputDocuments = review.inputDocuments.map((document) => Object.freeze({ ...document }));
  Object.freeze(inputDocuments);
  return Object.freeze({ ...review, inputDocuments });
}
