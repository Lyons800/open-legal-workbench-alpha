import type {
  CreateMatterConversationInput,
  CreateMatterConversationPlanInput,
  CreateMatterConversationTurnInput,
  MatterConversation,
  MatterConversationPlan,
  WorkspaceContract,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../processing-configuration.js';

export class MatterConversationError extends Error {
  override readonly name = 'MatterConversationError';
  constructor(
    readonly code:
      | 'CONVERSATION_CONFLICT'
      | 'CONVERSATION_NOT_READY'
      | 'CONVERSATION_CONTEXT_LIMIT'
      | 'CONVERSATION_PENDING'
      | 'CONVERSATION_UNKNOWN'
      | 'CONVERSATION_UNAVAILABLE',
  ) {
    super(code);
  }
}
export type MatterConversationTurnResponse = WorkspaceContract<'matter-conversation-turn-response'>;
export type MatterConversationPlanResponse = WorkspaceContract<'matter-conversation-plan-response'>;

/** All methods are creator-private and authorize the complete inherited source union.
 * Receipts, current policy, exact ancestors, CAS, admission and the outbox belong to one transaction. */
export interface MatterConversationStore {
  create(
    actor: string,
    matter: string,
    input: CreateMatterConversationInput,
  ): Promise<WorkspaceContract<'matter-conversation-response'> | null>;
  list(
    actor: string,
    matter: string,
  ): Promise<WorkspaceContract<'matter-conversation-list'> | null>;
  detail(
    actor: string,
    matter: string,
    conversation: string,
  ): Promise<WorkspaceContract<'matter-conversation-detail'> | null>;
  createPlan(
    actor: string,
    matter: string,
    conversation: string,
    input: CreateMatterConversationPlanInput,
  ): Promise<MatterConversationPlanResponse | null>;
  getPlan(
    actor: string,
    matter: string,
    conversation: string,
    plan: string,
  ): Promise<MatterConversationPlanResponse | null>;
  preflight(
    actor: string,
    matter: string,
    conversation: string,
    plan: string,
    profiles: readonly ConfiguredProcessor[],
  ): Promise<{
    readonly conversation: MatterConversation;
    readonly plan: MatterConversationPlan;
    readonly processing: readonly {
      readonly profileId: string;
      readonly configurationSha256: string;
      readonly allowed: boolean;
    }[];
  } | null>;
  /** Returns only an authorized immutable matching receipt, null when no receipt exists. */
  replaySubmit(
    actor: string,
    matter: string,
    conversation: string,
    input: CreateMatterConversationTurnInput,
  ): Promise<MatterConversationTurnResponse | null>;
  submit(
    actor: string,
    matter: string,
    conversation: string,
    input: CreateMatterConversationTurnInput,
    profile: ConfiguredProcessor,
  ): Promise<MatterConversationTurnResponse | null>;
  getTurn(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
  ): Promise<MatterConversationTurnResponse | null>;
  cancel(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
    operationId: string,
  ): Promise<MatterConversationTurnResponse | null>;
  result(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
  ): Promise<WorkspaceContract<'matter-conversation-result-response'> | null>;
  source(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
    document: string,
  ): Promise<WorkspaceContract<'matter-conversation-source-envelope'> | null>;
}
