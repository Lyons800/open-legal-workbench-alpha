import type {
  CreateModelReviewRunInput,
  ModelReviewRunStatus,
} from '@open-legal-workbench/contracts';
import type { ModelReviewManifest } from '../modules/model-review/index.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';

export class ModelReviewExecutionError extends Error {
  override readonly name = 'ModelReviewExecutionError';
  constructor(
    readonly code:
      | 'RUN_CONFLICT'
      | 'REVISION_CONFLICT'
      | 'INVALID_INPUT'
      | 'INPUT_LIMIT'
      | 'PROCESSING_DENIED'
      | 'BUDGET_UNAVAILABLE'
      | 'PROCESSOR_UNAVAILABLE',
  ) {
    super(code);
  }
}

export interface ModelReviewStore {
  submit(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateModelReviewRunInput,
    profile: ConfiguredProcessor,
  ): Promise<ModelReviewRunStatus | null>;
  list(
    principalId: string,
    matterId: string,
    reviewId: string,
  ): Promise<readonly ModelReviewRunStatus[]>;
  get(
    principalId: string,
    matterId: string,
    reviewId: string,
    runId: string,
  ): Promise<ModelReviewRunStatus | null>;
  cancel(
    principalId: string,
    matterId: string,
    reviewId: string,
    runId: string,
  ): Promise<ModelReviewRunStatus | null>;
}

/** A trusted worker handle; the database rechecks its fence and current authority on every use. */
export interface ModelReviewLease {
  readonly runId: string;
  readonly workerId: string;
  readonly fence: number;
  readonly profileId: string;
  readonly configurationSha256: string;
  readonly hasReceipt: boolean;
}

export interface ModelReviewSource {
  readonly documentVersionId: string;
  readonly extractionVersionId: string;
  readonly normalizedText: string;
}

export interface PreparedModelReview {
  readonly manifest: ModelReviewManifest;
  readonly invocationId: string;
  readonly body: string;
  /** Workflow one hashes its owned envelope; workflow two hashes exact prepared wire bytes. */
  readonly requestSha256: string;
  readonly sources: readonly ModelReviewSource[];
  /** Present only on the explicitly versioned assessment workflow. */
  readonly protocol?: {
    readonly adapterVersion: string;
    readonly contextSha256: string;
    readonly requestedModel: string;
  };
}

export interface ModelReviewUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface ModelReviewResponseMetadata {
  readonly httpStatus?: number;
  readonly providerRequestId?: string;
  /** Absence explicitly means unknown, never zero cost or zero tokens. */
  readonly usage?: ModelReviewUsage;
}

export interface ModelReviewReceipt extends ModelReviewResponseMetadata {
  readonly bytes: Uint8Array;
}

export type ModelReviewFailureCode = NonNullable<ModelReviewRunStatus['errorCode']>;

export interface ModelReviewWorkerStore<Request = PreparedModelReview> {
  claim(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;
  prepareDispatch(lease: ModelReviewLease, profile: ConfiguredProcessor): Promise<Request | null>;
  heartbeat(
    lease: ModelReviewLease,
    leaseMs: number,
    profile: ConfiguredProcessor,
  ): Promise<boolean>;
  storeReceipt(lease: ModelReviewLease, receipt: ModelReviewReceipt): Promise<boolean>;
  parkResponse(lease: ModelReviewLease): Promise<boolean>;
  fail(
    lease: ModelReviewLease,
    code: ModelReviewFailureCode,
    metadata?: ModelReviewResponseMetadata,
  ): Promise<boolean>;
}

/** The caller owns timeout, cancellation and bounded capture. No transport retry is permitted. */
export interface ModelReviewTransport<Request = PreparedModelReview> {
  dispatch(
    request: Request,
    signal: AbortSignal,
  ): Promise<{
    readonly httpStatus?: number;
    readonly body: AsyncIterable<Uint8Array>;
    readonly providerRequestId?: string;
    readonly usage?: ModelReviewUsage;
  }>;
}
