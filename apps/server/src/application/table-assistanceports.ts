import type {
  CreateTableAssistanceInput,
  CreateTableAssistanceBatchInput,
  TableAssistanceBatch,
  TableAssistanceBatchSummary,
  TableAssistanceBatchResponse,
  TableAssistanceRunStatus,
  TableAssistanceResult,
  ReviewTableDetail,
  ReviewInputDocument,
  FirmCriteriaAdoption,
  DocumentVersion,
  ExtractionVersion,
  SaveTableAssistanceInput,
  TableAssistanceSaveMutation,
  TableAssistanceSaveHistory,
} from '@open-legal-workbench/contracts';
import type { TableAssistanceManifest } from '../modules/table-assistance/index.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import type {
  ModelReviewLease,
  ModelReviewReceipt,
  ModelReviewResponseMetadata,
} from './model-reviewports.js';

export class TableAssistanceError extends Error {
  override readonly name = 'TableAssistanceError';
  constructor(
    readonly code:
      | 'RUN_CONFLICT'
      | 'REVISION_CONFLICT'
      | 'PROCESSING_DENIED'
      | 'PROCESSOR_UNAVAILABLE'
      | 'INPUT_LIMIT'
      | 'BUDGET_UNAVAILABLE',
  ) {
    super(code);
  }
}
export interface TableAssistancePlanInput {
  readonly runId: string;
  readonly firmId: string;
  readonly matterId: string;
  readonly principalId: string;
  readonly table: ReviewTableDetail;
  readonly row: ReviewInputDocument;
  readonly criterionId: string;
  readonly expectedCellRevision: number;
  readonly origin: FirmCriteriaAdoption | null;
  readonly policyRevision: number;
  readonly profile: ConfiguredProcessor;
  readonly source: {
    readonly document: DocumentVersion;
    readonly extraction: ExtractionVersion;
    readonly warnings: readonly string[];
  };
}
export interface PreparedTableAssistance {
  readonly manifest: TableAssistanceManifest;
  readonly invocationId: string;
  readonly body: string;
  readonly requestSha256: string;
  readonly contextSha256: string;
  readonly source: {
    readonly document: DocumentVersion;
    readonly extraction: ExtractionVersion;
    readonly warnings: readonly string[];
  };
}
/** Pure code-owned planning only. No credential, network or database capability. */
export type TableAssistancePlanner = (input: TableAssistancePlanInput) => {
  readonly manifest: TableAssistanceManifest;
  readonly body: string;
  readonly requestSha256: string;
  readonly contextSha256: string;
};
export interface TableAssistanceDraft {
  readonly output: unknown;
  readonly returnedModel: string;
  readonly providerResponseId: string;
  readonly usage?: { readonly inputTokens: number; readonly outputTokens: number };
}
export type TableAssistanceReceiptDecoder = (
  input: TableAssistanceValidationInput,
) => TableAssistanceDraft;
export interface TableAssistanceValidationInput extends PreparedTableAssistance {
  readonly profile: ConfiguredProcessor;
  readonly receipt: ModelReviewReceipt;
}
export interface TableAssistanceStore {
  replaySubmitBatch(
    actor: string,
    matter: string,
    table: string,
    input: CreateTableAssistanceBatchInput,
  ): Promise<{ readonly batch: TableAssistanceBatch | null; readonly replay: boolean } | null>;
  submitBatch(
    actor: string,
    matter: string,
    table: string,
    input: CreateTableAssistanceBatchInput,
    profile: ConfiguredProcessor,
  ): Promise<TableAssistanceBatchResponse | null>;
  listBatches(
    actor: string,
    matter: string,
    table: string,
  ): Promise<readonly TableAssistanceBatchSummary[] | null>;
  getBatch(
    actor: string,
    matter: string,
    table: string,
    batchId: string,
  ): Promise<TableAssistanceBatch | null>;
  cancelBatch(
    actor: string,
    matter: string,
    table: string,
    batchId: string,
    operationId: string,
  ): Promise<TableAssistanceBatchResponse | null>;

  /** null means unavailable authority; run:null means authorized with no committed enqueue receipt. */
  replaySubmit(
    actor: string,
    matter: string,
    table: string,
    row: string,
    criterion: string,
    input: CreateTableAssistanceInput,
  ): Promise<
    | { readonly run: TableAssistanceRunStatus; readonly replay: true }
    | { readonly run: null; readonly replay: false }
    | null
  >;
  save(
    actor: string,
    matter: string,
    table: string,
    run: string,
    input: SaveTableAssistanceInput,
  ): Promise<TableAssistanceSaveMutation | null>;
  saveHistory(
    actor: string,
    matter: string,
    table: string,
    row: string,
    criterion: string,
  ): Promise<TableAssistanceSaveHistory | null>;
  preflight(
    actor: string,
    matter: string,
    table: string,
    row: string,
    criterion: string,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<{
    readonly expectedCellRevision: number;
    readonly processing: readonly {
      readonly profileId: string;
      readonly configurationSha256: string;
      readonly allowed: boolean;
    }[];
  } | null>;
  submit(
    actor: string,
    matter: string,
    table: string,
    row: string,
    criterion: string,
    input: CreateTableAssistanceInput,
    profile: ConfiguredProcessor,
  ): Promise<{ readonly run: TableAssistanceRunStatus; readonly replay: boolean } | null>;
  list(
    actor: string,
    matter: string,
    table: string,
    row: string,
    criterion: string,
  ): Promise<readonly TableAssistanceRunStatus[] | null>;
  get(
    actor: string,
    matter: string,
    table: string,
    run: string,
  ): Promise<TableAssistanceRunStatus | null>;
  cancel(
    actor: string,
    matter: string,
    table: string,
    run: string,
    operationId: string,
  ): Promise<{ readonly run: TableAssistanceRunStatus; readonly replay: boolean } | null>;
  getResult(
    actor: string,
    matter: string,
    table: string,
    run: string,
  ): Promise<TableAssistanceResult | null>;
}
export interface TableAssistanceWorkerStore {
  claim(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;
  claimValidation(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;
  prepareDispatch(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
  ): Promise<PreparedTableAssistance | null>;
  loadValidation(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
  ): Promise<TableAssistanceValidationInput | null>;
  heartbeat(
    lease: ModelReviewLease,
    leaseMs: number,
    profile: ConfiguredProcessor,
  ): Promise<boolean>;
  storeReceipt(lease: ModelReviewLease, receipt: ModelReviewReceipt): Promise<boolean>;
  parkResponse(lease: ModelReviewLease): Promise<boolean>;
  fail(
    lease: ModelReviewLease,
    code: NonNullable<TableAssistanceRunStatus['errorCode']>,
    metadata?: ModelReviewResponseMetadata,
  ): Promise<boolean>;
  publish(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
    draft: TableAssistanceDraft,
  ): Promise<TableAssistanceResult | null>;
}
