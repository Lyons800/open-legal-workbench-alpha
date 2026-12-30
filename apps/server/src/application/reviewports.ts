import type {
  CreateReviewInput,
  CreateEditProposalInput,
  ReviseEditProposalInput,
  RecordEditProposalDecisionInput,
  EditProposalWorkspace,
  EditProposalMutation,
  CreateReviewFindingInput,
  RecordReviewDecisionInput,
  ReviewCase,
  ReviewDetail,
} from '@open-legal-workbench/contracts';

export class ReviewCapacityError extends Error {
  constructor(readonly code: 'REVIEW_LIMIT' | 'FINDING_LIMIT' | 'DECISION_LIMIT') {
    super(code);
    this.name = 'ReviewCapacityError';
  }
}

/** Subject and matter are authoritative context, never fields accepted from review request bodies. */
export interface ReviewStore {
  proposalWorkspace(
    principalId: string,
    matterId: string,
    reviewId: string,
  ): Promise<EditProposalWorkspace | null>;
  createProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateEditProposalInput,
  ): Promise<EditProposalMutation | null>;
  reviseProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    input: ReviseEditProposalInput,
  ): Promise<EditProposalMutation | null>;
  decideProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    input: RecordEditProposalDecisionInput,
  ): Promise<EditProposalMutation | null>;
  list(principalId: string, matterId: string): Promise<ReviewCase[]>;
  create(principalId: string, matterId: string, input: CreateReviewInput): Promise<ReviewDetail>;
  get(principalId: string, matterId: string, reviewId: string): Promise<ReviewDetail | null>;
  addFinding(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateReviewFindingInput,
  ): Promise<ReviewDetail | null>;
  recordDecision(
    principalId: string,
    matterId: string,
    reviewId: string,
    findingId: string,
    input: RecordReviewDecisionInput,
  ): Promise<ReviewDetail | null>;
}
