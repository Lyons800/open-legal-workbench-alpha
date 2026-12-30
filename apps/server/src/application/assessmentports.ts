import type { CreateModelReviewRunInput } from '@open-legal-workbench/contracts';
import type {
  AssessmentRunStatus,
  AssessmentResult,
  PromoteAssessmentInput,
  AssessmentPromotionReceipt,
} from '@open-legal-workbench/contracts';
import type { ModelReviewManifest, ModelResponseReceipt } from '../modules/model-review/index.js';
import type { AssessmentContext, AssessmentSource } from '../modules/model-review/index.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import type {
  ModelReviewLease,
  ModelReviewWorkerStore,
  ModelReviewUsage,
} from './model-reviewports.js';

export interface AssessmentDispatchPlan {
  readonly context: AssessmentContext;
  readonly body: string;
  readonly requestSha256: string;
  readonly inputBytes: number;
  readonly adapterVersion: string;
  readonly requestedModel: string;
}

/** Code-owned synchronous planner. No credential reads, network or database effects are allowed. */
export type ModelReviewDispatchPlanner = (
  manifest: ModelReviewManifest,
  sources: readonly AssessmentSource[],
  profile: ConfiguredProcessor,
) => AssessmentDispatchPlan;

export interface AssessmentDraft {
  readonly output: unknown;
  readonly returnedModel: string;
  readonly providerResponseId: string;
  readonly usage?: ModelReviewUsage;
}

/** Decode only bounded stored bytes. No transport, credentials or other effects are permitted. */
export type AssessmentReceiptDecoder = (input: AssessmentValidationInput) => AssessmentDraft;

export interface AssessmentValidationInput {
  readonly manifest: ModelReviewManifest;
  readonly context: AssessmentContext;
  readonly sources: readonly AssessmentSource[];
  readonly invocationId: string;
  readonly requestSha256: string;
  readonly adapterVersion: string;
  readonly requestedModel: string;
  readonly receipt: { readonly bytes: Uint8Array; readonly metadata: ModelResponseReceipt };
}

export type AssessmentFailureCode = NonNullable<AssessmentRunStatus['errorCode']>;

export class AssessmentProtocolError extends Error {
  override readonly name: string = 'AssessmentProtocolError';
  constructor(readonly code: AssessmentFailureCode) {
    super(code);
  }
}

/** Validation/recovery deliberately has no inference transport or credential capability. */
export interface AssessmentValidationStore {
  claimValidation(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;
  loadValidation(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
  ): Promise<AssessmentValidationInput | null>;
  heartbeat(
    lease: ModelReviewLease,
    leaseMs: number,
    profile: ConfiguredProcessor,
  ): Promise<boolean>;
  publish(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
    draft: AssessmentDraft,
  ): Promise<AssessmentResult | null>;
  failValidation(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
    code: AssessmentFailureCode,
  ): Promise<boolean>;
}

export interface AssessmentStore {
  submit(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateModelReviewRunInput,
    profile: ConfiguredProcessor,
  ): Promise<AssessmentRunStatus | null>;
  list(
    principalId: string,
    matterId: string,
    reviewId: string,
  ): Promise<readonly AssessmentRunStatus[]>;
  get(
    principalId: string,
    matterId: string,
    reviewId: string,
    runId: string,
  ): Promise<AssessmentRunStatus | null>;
  cancel(
    principalId: string,
    matterId: string,
    reviewId: string,
    runId: string,
  ): Promise<AssessmentRunStatus | null>;
  getResult(
    principalId: string,
    matterId: string,
    reviewId: string,
    resultId: string,
  ): Promise<AssessmentResult | null>;
  promote(
    principalId: string,
    matterId: string,
    reviewId: string,
    resultId: string,
    criterionId: string,
    input: PromoteAssessmentInput,
  ): Promise<AssessmentPromotionReceipt | null>;
}

export type AssessmentExecutionStore = AssessmentStore &
  ModelReviewWorkerStore &
  AssessmentValidationStore;
