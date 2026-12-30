import type {
  CreateMatterAssistantInput,
  CreateMatterEvidenceNoteInput,
  MatterNoteEvidencePreflight,
  MatterNoteVersionV2,
  MatterNoteDetailV2,
  MatterNoteMutationV2,
  MatterAssistantRunStatus,
  MatterAssistantResult,
  ReviewInputDocument,
  MatterAssistantSourceResponse,
  MatterRetrievalPlan,
  CreateMatterNoteInput,
  ReviseMatterNoteInput,
  MatterNoteMutation,
  MatterNoteDetail,
  MatterNoteVersion,
} from '@open-legal-workbench/contracts';
import type {
  MatterAssistantManifest,
  MatterAssistantSource,
  MatterConversationManifestBinding,
  MatterConversationPassageMaterial,
} from '../modules/matter-assistant/index.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import type {
  ModelReviewLease,
  ModelReviewReceipt,
  ModelReviewResponseMetadata,
} from './model-reviewports.js';
export class MatterAssistantError extends Error {
  override readonly name = 'MatterAssistantError';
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
export interface MatterAssistantPlanInput {
  readonly runId: string;
  readonly firmId: string;
  readonly matterId: string;
  readonly principalId: string;
  readonly question: string;
  readonly refs: readonly ReviewInputDocument[];
  readonly policyRevision: number;
  readonly profile: ConfiguredProcessor;
  readonly sources: readonly MatterAssistantSource[];
  readonly retrieval?: MatterRetrievalPlan;
  readonly conversation?: MatterConversationManifestBinding;
  readonly conversationMaterials?: readonly MatterConversationPassageMaterial[];
}
export interface PreparedMatterAssistant {
  readonly manifest: MatterAssistantManifest;
  readonly invocationId: string;
  readonly body: string;
  readonly requestSha256: string;
  readonly contextSha256: string;
  readonly sources: readonly MatterAssistantSource[];
  readonly conversationMaterials?: readonly MatterConversationPassageMaterial[];
}
export type MatterAssistantPlanner = (input: MatterAssistantPlanInput) => {
  readonly manifest: MatterAssistantManifest;
  readonly body: string;
  readonly requestSha256: string;
  readonly contextSha256: string;
};
export interface MatterAssistantDraft {
  readonly output: unknown;
  readonly returnedModel: string;
  readonly providerResponseId: string;
  readonly usage?: { readonly inputTokens: number; readonly outputTokens: number };
}
export interface MatterAssistantValidationInput extends PreparedMatterAssistant {
  readonly profile: ConfiguredProcessor;
  readonly receipt: ModelReviewReceipt;
}
export type MatterAssistantReceiptDecoder = (
  input: MatterAssistantValidationInput,
) => MatterAssistantDraft;
export interface MatterAssistantStore {
  getRetrievalPlan?(
    actor: string,
    matter: string,
    run: string,
  ): Promise<MatterRetrievalPlan | null>;
  listRetrieved?(
    actor: string,
    matter: string,
  ): Promise<
    | readonly {
        run: MatterAssistantRunStatus;
        plan: { id: string; planSha256: string; scopeCount: number; passageCount: number };
      }[]
    | null
  >;
  replaySubmit(
    actor: string,
    matter: string,
    input: CreateMatterAssistantInput,
    retrieval?: MatterRetrievalPlan,
  ): Promise<{ run: MatterAssistantRunStatus | null; replay: boolean } | null>;
  preflight(
    actor: string,
    matter: string,
    refs: readonly ReviewInputDocument[],
    profiles: readonly ConfiguredProcessor[],
    retrieval?: MatterRetrievalPlan,
  ): Promise<{
    readonly processing: readonly {
      profileId: string;
      configurationSha256: string;
      allowed: boolean;
    }[];
  } | null>;
  submit(
    actor: string,
    matter: string,
    input: CreateMatterAssistantInput,
    profile: ConfiguredProcessor,
    retrieval?: MatterRetrievalPlan,
  ): Promise<{ run: MatterAssistantRunStatus; replay: boolean } | null>;
  list(
    actor: string,
    matter: string,
    retrieved?: boolean,
  ): Promise<readonly MatterAssistantRunStatus[] | null>;
  get(
    actor: string,
    matter: string,
    run: string,
    retrieved?: boolean,
  ): Promise<MatterAssistantRunStatus | null>;
  cancel(
    actor: string,
    matter: string,
    run: string,
    operationId: string,
    retrieved?: boolean,
  ): Promise<{ run: MatterAssistantRunStatus; replay: boolean } | null>;
  getResult(
    actor: string,
    matter: string,
    run: string,
    retrieved?: boolean,
  ): Promise<MatterAssistantResult | null>;
  source(
    actor: string,
    matter: string,
    owner: string,
    document: string,
    note?: boolean,
    retrieved?: boolean,
  ): Promise<MatterAssistantSourceResponse | null>;
  preflightNoteEvidence(
    actor: string,
    matter: string,
    evidenceIds: readonly string[],
  ): Promise<MatterNoteEvidencePreflight | null>;
  createEvidenceNote(
    actor: string,
    matter: string,
    input: CreateMatterEvidenceNoteInput,
  ): Promise<MatterNoteMutationV2 | null>;
  listNotesV2(actor: string, matter: string): Promise<readonly MatterNoteVersionV2[] | null>;
  getNoteV2(actor: string, matter: string, note: string): Promise<MatterNoteDetailV2 | null>;
  reviseNoteV2(
    actor: string,
    matter: string,
    note: string,
    input: ReviseMatterNoteInput,
  ): Promise<MatterNoteMutationV2 | null>;
  noteSourceV2(
    actor: string,
    matter: string,
    note: string,
    document: string,
  ): Promise<MatterAssistantSourceResponse | null>;
  listNotes(actor: string, matter: string): Promise<readonly MatterNoteVersion[] | null>;
  getNote(actor: string, matter: string, note: string): Promise<MatterNoteDetail | null>;
  createNote(
    actor: string,
    matter: string,
    input: CreateMatterNoteInput,
  ): Promise<MatterNoteMutation | null>;
  reviseNote(
    actor: string,
    matter: string,
    note: string,
    input: ReviseMatterNoteInput,
  ): Promise<MatterNoteMutation | null>;
}
export interface MatterAssistantWorkerStore {
  claimConversation?(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;
  claimConversationValidation?(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;

  claimRetrieved?(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;
  claimRetrievedValidation?(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<ModelReviewLease | null>;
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
  ): Promise<PreparedMatterAssistant | null>;
  loadValidation(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
  ): Promise<MatterAssistantValidationInput | null>;
  heartbeat(
    lease: ModelReviewLease,
    leaseMs: number,
    profile: ConfiguredProcessor,
  ): Promise<boolean>;
  storeReceipt(lease: ModelReviewLease, receipt: ModelReviewReceipt): Promise<boolean>;
  parkResponse(lease: ModelReviewLease): Promise<boolean>;
  fail(
    lease: ModelReviewLease,
    code: NonNullable<MatterAssistantRunStatus['errorCode']>,
    metadata?: ModelReviewResponseMetadata,
  ): Promise<boolean>;
  publish(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
    draft: MatterAssistantDraft,
  ): Promise<MatterAssistantResult | null>;
}
