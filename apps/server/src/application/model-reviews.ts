import { assertContract, type CreateModelReviewRunInput } from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import { ApplicationError } from './workbench.js';
import type { ModelReviewStore } from './model-reviewports.js';

const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');

/** The API never accepts processing authority, processor endpoints, credentials or frozen manifests. */
export class ModelReviews {
  constructor(
    private readonly dependencies: {
      readonly store: ModelReviewStore;
      readonly profiles: readonly ConfiguredProcessor[];
      /** Code-owned adapter capability. An operator file cannot enable an unimplemented dispatcher. */
      readonly availableDispatchers: ReadonlySet<string>;
    },
  ) {}

  async submit(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateModelReviewRunInput,
  ) {
    assertContract('create-model-review-run-input', input);
    const profile = this.dependencies.profiles.find((item) => item.id === input.profileId);
    if (!profile?.reviewBudget || !this.dependencies.availableDispatchers.has(profile.id)) {
      throw new ApplicationError(
        'PROCESSOR_UNAVAILABLE',
        503,
        'Review execution is unavailable for this processor.',
      );
    }
    const run = await this.dependencies.store.submit(
      principalId,
      matterId,
      reviewId,
      input,
      profile,
    );
    if (!run) throw unavailable();
    return { run };
  }

  async list(principalId: string, matterId: string, reviewId: string) {
    return { runs: await this.dependencies.store.list(principalId, matterId, reviewId) };
  }

  async get(principalId: string, matterId: string, reviewId: string, runId: string) {
    const run = await this.dependencies.store.get(principalId, matterId, reviewId, runId);
    if (!run) throw unavailable();
    return { run };
  }

  async cancel(principalId: string, matterId: string, reviewId: string, runId: string) {
    const run = await this.dependencies.store.cancel(principalId, matterId, reviewId, runId);
    if (!run) throw unavailable();
    return { run };
  }
}
