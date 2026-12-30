import type {
  CreateReviewInput,
  CreateEditProposalInput,
  ReviseEditProposalInput,
  RecordEditProposalDecisionInput,
  CreateReviewFindingInput,
  RecordReviewDecisionInput,
} from '@open-legal-workbench/contracts';
import type { ReviewStore } from './reviewports.js';
import { ApplicationError } from './workbench.js';
export { ReviewCapacityError } from './reviewports.js';

const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');

/** Human review operations share the repository's complete source-lineage authorization boundary. */
export class Reviews {
  constructor(private readonly dependencies: { readonly store: ReviewStore }) {}
  async proposalWorkspace(principalId: string, matterId: string, reviewId: string) {
    const workspace = await this.dependencies.store.proposalWorkspace(
      principalId,
      matterId,
      reviewId,
    );
    if (!workspace) throw unavailable();
    return { workspace };
  }
  async createProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateEditProposalInput,
  ) {
    const result = await this.dependencies.store.createProposal(
      principalId,
      matterId,
      reviewId,
      input,
    );
    if (!result) throw unavailable();
    return result;
  }
  async reviseProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    input: ReviseEditProposalInput,
  ) {
    const result = await this.dependencies.store.reviseProposal(
      principalId,
      matterId,
      reviewId,
      proposalId,
      input,
    );
    if (!result) throw unavailable();
    return result;
  }
  async decideProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    input: RecordEditProposalDecisionInput,
  ) {
    const result = await this.dependencies.store.decideProposal(
      principalId,
      matterId,
      reviewId,
      proposalId,
      input,
    );
    if (!result) throw unavailable();
    return result;
  }
  async list(principalId: string, matterId: string) {
    return { reviews: await this.dependencies.store.list(principalId, matterId) };
  }
  async create(principalId: string, matterId: string, input: CreateReviewInput) {
    return { review: await this.dependencies.store.create(principalId, matterId, input) };
  }
  async get(principalId: string, matterId: string, reviewId: string) {
    const review = await this.dependencies.store.get(principalId, matterId, reviewId);
    if (!review) throw unavailable();
    return { review };
  }
  async addFinding(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateReviewFindingInput,
  ) {
    const review = await this.dependencies.store.addFinding(principalId, matterId, reviewId, input);
    if (!review) throw unavailable();
    return { review };
  }
  async recordDecision(
    principalId: string,
    matterId: string,
    reviewId: string,
    findingId: string,
    input: RecordReviewDecisionInput,
  ) {
    const review = await this.dependencies.store.recordDecision(
      principalId,
      matterId,
      reviewId,
      findingId,
      input,
    );
    if (!review) throw unavailable();
    return { review };
  }
}
