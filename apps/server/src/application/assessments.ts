import {
  assertContract,
  type CreateAssessmentRunInput,
  type PromoteAssessmentInput,
  type AssessmentWorkspace,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import type { AssessmentStore } from './assessmentports.js';
import type { AssessmentWorkspaceStore } from './assessment-workspaceports.js';
import { ApplicationError } from './workbench.js';

const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');

/** Versioned assessed review, separate from legacy unvalidated receipt resources. */
export class Assessments {
  constructor(
    private readonly options: {
      readonly store: AssessmentStore & AssessmentWorkspaceStore;
      readonly profiles: readonly ConfiguredProcessor[];
      readonly availableDispatchers: ReadonlySet<string>;
    },
  ) {}

  async workspace(actor: string, matter: string, review: string) {
    const { profiles, availableDispatchers, store } = this.options;
    const snapshot = await store.workspace(
      actor,
      matter,
      review,
      profiles.map((profile) => ({
        profileId: profile.id,
        configurationSha256: profile.configurationSha256,
      })),
    );
    if (!snapshot) throw unavailable();
    const workspace: AssessmentWorkspace = {
      reviewId: snapshot.reviewId,
      inputSetSha256: snapshot.inputSetSha256,
      supportedInputSet: snapshot.supportedInputSet,
      executionEnabled: profiles.some((profile) => availableDispatchers.has(profile.id)),
      profiles: profiles.map((profile) => {
        const available =
          availableDispatchers.has(profile.id) && profile.reviewBudget !== undefined;
        const processingAllowed =
          available &&
          snapshot.processing.some(
            (decision) =>
              decision.profileId === profile.id &&
              decision.configurationSha256 === profile.configurationSha256 &&
              decision.decision.allowed,
          );
        return {
          id: profile.id,
          configurationSha256: profile.configurationSha256,
          model: profile.model,
          processingMode: profile.processingMode,
          declaredProcessingLocation: profile.processingLocation,
          dataPolicyReference: profile.dataPolicyReference,
          storeResponses: false,
          available,
          processingAllowed,
          processingReason: !available
            ? 'unavailable'
            : processingAllowed
              ? 'allowed'
              : 'approval-required',
        };
      }),
      results: [...snapshot.results],
      resultsTruncated: snapshot.resultsTruncated,
      promotions: [...snapshot.promotions],
    };
    assertContract('assessment-workspace', workspace);
    return { workspace };
  }

  async requestSummary(actor: string, matter: string, review: string, runId: string) {
    const request = await this.options.store.requestSummary(actor, matter, review, runId);
    if (!request) throw unavailable();
    return { request };
  }

  async submit(
    actor: string,
    matter: string,
    review: string,
    input: CreateAssessmentRunInput,
    expectedConfigurationSha256?: string,
  ) {
    assertContract('create-assessment-run-input', input);
    if (
      expectedConfigurationSha256 !== undefined &&
      (typeof expectedConfigurationSha256 !== 'string' ||
        !/^[a-f0-9]{64}$/.test(expectedConfigurationSha256))
    )
      throw new ApplicationError('INVALID_INPUT', 400, 'The processor precondition is invalid.');
    const profile = this.options.profiles.find((item) => item.id === input.profileId);
    if (
      expectedConfigurationSha256 !== undefined &&
      profile?.configurationSha256 !== expectedConfigurationSha256
    )
      throw new ApplicationError(
        'PROCESSOR_CHANGED',
        412,
        'The configured processor changed. Review its current details before starting a new assessment.',
      );
    if (!profile?.reviewBudget || !this.options.availableDispatchers.has(profile.id))
      throw new ApplicationError(
        'PROCESSOR_UNAVAILABLE',
        503,
        'Assessment execution is unavailable for this processor.',
      );
    const run = await this.options.store.submit(actor, matter, review, input, profile);
    if (!run) throw unavailable();
    return { run };
  }
  async list(actor: string, matter: string, review: string) {
    return { runs: await this.options.store.list(actor, matter, review) };
  }
  async get(actor: string, matter: string, review: string, id: string) {
    const run = await this.options.store.get(actor, matter, review, id);
    if (!run) throw unavailable();
    return { run };
  }
  async cancel(actor: string, matter: string, review: string, id: string) {
    const run = await this.options.store.cancel(actor, matter, review, id);
    if (!run) throw unavailable();
    return { run };
  }
  async getResult(actor: string, matter: string, review: string, id: string) {
    const result = await this.options.store.getResult(actor, matter, review, id);
    if (!result) throw unavailable();
    return { result };
  }
  async promote(
    actor: string,
    matter: string,
    review: string,
    resultId: string,
    input: PromoteAssessmentInput,
  ) {
    assertContract('promote-assessment-input', input);
    const receipt = await this.options.store.promote(
      actor,
      matter,
      review,
      resultId,
      input.criterionId,
      input,
    );
    if (!receipt) throw unavailable();
    return receipt;
  }
}
