import {
  assertContract,
  type CreateMatterConversationInput,
  type CreateMatterConversationPlanInput,
  type CreateMatterConversationTurnInput,
  type MatterConversation,
  type MatterConversationPlan,
  type MatterConversationPreflight,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import { sameMatterAssistantValue } from '../modules/matter-assistant/index.js';
import { ApplicationError } from './workbench.js';
import {
  MatterConversationError,
  type MatterConversationStore,
  type MatterConversationTurnResponse,
} from './matter-conversationports.js';
const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');

/** Creator-private conversation facade. Persistence retains the authoritative policy/receipt/CAS boundary. */
export class MatterConversations {
  constructor(
    private readonly options: {
      readonly store: MatterConversationStore;
      readonly profiles: readonly ConfiguredProcessor[];
      readonly availableDispatchers: ReadonlySet<string>;
    },
  ) {}
  private owned(value: MatterConversation, actor: string, matter: string, id?: string) {
    if (
      value.createdBy !== actor.toLowerCase() ||
      value.matterId !== matter.toLowerCase() ||
      (id !== undefined && value.id !== id.toLowerCase())
    )
      throw unavailable();
  }
  private planBinding(
    plan: MatterConversationPlan,
    conversation: MatterConversation,
    actor: string,
    matter: string,
    id: string,
  ) {
    this.owned(conversation, actor, matter, id);
    if (
      plan.conversationId !== conversation.id ||
      plan.matterId !== conversation.matterId ||
      plan.requestedBy !== conversation.createdBy
    )
      throw unavailable();
  }
  async create(actor: string, matter: string, input: CreateMatterConversationInput) {
    assertContract('create-matter-conversation-input', input);
    const response = await this.options.store.create(actor, matter, input);
    if (!response) throw unavailable();
    assertContract('matter-conversation-response', response);
    this.owned(response.conversation, actor, matter, input.conversationId);
    return response;
  }
  private turnBinding(
    response: MatterConversationTurnResponse,
    actor: string,
    matter: string,
    id: string,
    turnId?: string,
  ) {
    this.planBinding(response.plan, response.conversation, actor, matter, id);
    if (
      (turnId !== undefined && response.turn.id !== turnId.toLowerCase()) ||
      response.turn.conversationId !== id.toLowerCase() ||
      response.turn.createdBy !== actor.toLowerCase() ||
      response.run.requestedBy !== actor.toLowerCase() ||
      response.run.matterId !== matter.toLowerCase() ||
      response.turn.runId !== response.run.id ||
      response.turn.planId !== response.plan.id ||
      response.turn.planSha256 !== response.plan.planSha256 ||
      response.turn.number !== response.plan.expectedRevision + 1 ||
      response.run.question !== response.plan.question ||
      !sameMatterAssistantValue(response.run.sources, response.plan.contextSources)
    )
      throw unavailable();
  }
  async list(actor: string, matter: string) {
    const response = await this.options.store.list(actor, matter);
    if (!response) throw unavailable();
    assertContract('matter-conversation-list', response);
    if (
      response.matterId !== matter.toLowerCase() ||
      response.conversations.some(
        (value) =>
          value.createdBy !== actor.toLowerCase() || value.matterId !== matter.toLowerCase(),
      )
    )
      throw unavailable();
    return response;
  }
  async detail(actor: string, matter: string, id: string) {
    const response = await this.options.store.detail(actor, matter, id);
    if (!response) throw unavailable();
    assertContract('matter-conversation-detail', response);
    this.owned(response.conversation, actor, matter, id);
    return response;
  }
  async createPlan(
    actor: string,
    matter: string,
    id: string,
    input: CreateMatterConversationPlanInput,
  ) {
    assertContract('create-matter-conversation-plan-input', input);
    const response = await this.options.store.createPlan(actor, matter, id, input);
    if (!response) throw unavailable();
    assertContract('matter-conversation-plan-response', response);
    this.planBinding(response.plan, response.conversation, actor, matter, id);
    if (
      response.plan.id !== input.planId.toLowerCase() ||
      response.plan.question !== input.question ||
      response.plan.expectedRevision !== input.expectedRevision ||
      (response.plan.expectedHeadTurnId !== input.expectedHeadTurnId?.toLowerCase() &&
        !(response.plan.expectedHeadTurnId === null && input.expectedHeadTurnId === null))
    )
      throw new MatterConversationError('CONVERSATION_CONFLICT');
    return response;
  }
  async plan(actor: string, matter: string, id: string, planId: string) {
    const response = await this.options.store.getPlan(actor, matter, id, planId);
    if (!response) throw unavailable();
    assertContract('matter-conversation-plan-response', response);
    this.planBinding(response.plan, response.conversation, actor, matter, id);
    if (response.plan.id !== planId.toLowerCase()) throw unavailable();
    return response;
  }
  async preflight(actor: string, matter: string, id: string, planId: string) {
    const response = await this.options.store.preflight(
      actor,
      matter,
      id,
      planId,
      this.options.profiles,
    );
    if (!response) throw unavailable();
    this.planBinding(response.plan, response.conversation, actor, matter, id);
    if (
      response.plan.id !== planId.toLowerCase() ||
      response.plan.outcome !== 'ready' ||
      response.plan.expectedRevision !== response.conversation.revision ||
      response.plan.expectedHeadTurnId !== response.conversation.headTurnId ||
      !response.conversation.continuation.allowed
    )
      throw new MatterConversationError('CONVERSATION_NOT_READY');
    const preflight: MatterConversationPreflight = {
      matterId: response.conversation.matterId,
      sources: response.plan.contextSources,
      executionEnabled: this.options.profiles.some((profile) =>
        this.options.availableDispatchers.has(profile.id),
      ),
      profiles: this.options.profiles.map((profile) => {
        const available =
            this.options.availableDispatchers.has(profile.id) && Boolean(profile.reviewBudget),
          processingAllowed =
            available &&
            response.processing.some(
              (permission) =>
                permission.profileId === profile.id &&
                permission.configurationSha256 === profile.configurationSha256 &&
                permission.allowed,
            );
        return {
          id: profile.id,
          configurationSha256: profile.configurationSha256,
          model: profile.model,
          processingMode: profile.processingMode,
          declaredProcessingLocation: profile.processingLocation,
          dataPolicyReference: profile.dataPolicyReference,
          storeResponses: false as const,
          available,
          processingAllowed,
          processingReason: !available
            ? ('unavailable' as const)
            : processingAllowed
              ? ('allowed' as const)
              : ('approval-required' as const),
        };
      }),
    };
    const value = { conversation: response.conversation, plan: response.plan, preflight };
    assertContract('matter-conversation-preflight', value);
    return value;
  }
  async submit(
    actor: string,
    matter: string,
    id: string,
    input: CreateMatterConversationTurnInput,
  ) {
    assertContract('create-matter-conversation-turn-input', input);
    const { plan } = await this.plan(actor, matter, id, input.planId);
    if (
      plan.planSha256 !== input.planSha256 ||
      plan.expectedRevision !== input.expectedRevision ||
      (plan.expectedHeadTurnId !== input.expectedHeadTurnId?.toLowerCase() &&
        !(plan.expectedHeadTurnId === null && input.expectedHeadTurnId === null))
    )
      throw new MatterConversationError('CONVERSATION_CONFLICT');
    const replay = await this.options.store.replaySubmit(actor, matter, id, input);
    if (replay) {
      assertContract('matter-conversation-turn-response', replay);
      this.turnBinding(replay, actor, matter, id, input.turnId);
      if (
        replay.run.id !== input.runId.toLowerCase() ||
        replay.plan.id !== input.planId.toLowerCase() ||
        replay.plan.planSha256 !== input.planSha256 ||
        replay.run.profileId !== input.profileId ||
        replay.run.configurationSha256 !== input.configurationSha256
      )
        throw new MatterConversationError('CONVERSATION_CONFLICT');
      return replay;
    }
    if (plan.outcome !== 'ready') throw new MatterConversationError('CONVERSATION_NOT_READY');
    const profile = this.options.profiles.find((value) => value.id === input.profileId);
    if (profile && profile.configurationSha256 !== input.configurationSha256)
      throw new ApplicationError(
        'PROCESSOR_CHANGED',
        412,
        'The configured processor changed. Inspect its current details before requesting assistance.',
      );
    if (!profile?.reviewBudget || !this.options.availableDispatchers.has(profile.id))
      throw new ApplicationError(
        'PROCESSOR_UNAVAILABLE',
        503,
        'Matter assistance is unavailable for this processor.',
      );
    const response = await this.options.store.submit(actor, matter, id, input, profile);
    if (!response) throw unavailable();
    assertContract('matter-conversation-turn-response', response);
    this.turnBinding(response, actor, matter, id, input.turnId);
    if (
      response.run.id !== input.runId.toLowerCase() ||
      response.plan.id !== input.planId.toLowerCase() ||
      response.plan.planSha256 !== input.planSha256 ||
      response.run.profileId !== input.profileId ||
      response.run.configurationSha256 !== input.configurationSha256
    )
      throw new MatterConversationError('CONVERSATION_CONFLICT');
    return response;
  }
  async getTurn(actor: string, matter: string, id: string, turnId: string) {
    const response = await this.options.store.getTurn(actor, matter, id, turnId);
    if (!response) throw unavailable();
    assertContract('matter-conversation-turn-response', response);
    this.turnBinding(response, actor, matter, id, turnId);
    if (
      response.turn.id !== turnId.toLowerCase() ||
      response.turn.conversationId !== id.toLowerCase() ||
      response.turn.runId !== response.run.id ||
      response.turn.planId !== response.plan.id ||
      response.turn.planSha256 !== response.plan.planSha256
    )
      throw unavailable();
    return response;
  }
  async cancel(actor: string, matter: string, id: string, turnId: string, input: unknown) {
    assertContract('cancel-matter-assistant-input', input);
    const response = await this.options.store.cancel(actor, matter, id, turnId, input.operationId);
    if (!response) throw unavailable();
    assertContract('matter-conversation-turn-response', response);
    this.turnBinding(response, actor, matter, id, turnId);
    if (response.turn.id !== turnId.toLowerCase()) throw unavailable();
    return response;
  }
  async result(actor: string, matter: string, id: string, turnId: string) {
    const response = await this.options.store.result(actor, matter, id, turnId);
    if (!response) throw unavailable();
    assertContract('matter-conversation-result-response', response);
    this.turnBinding({ ...response, replay: false }, actor, matter, id, turnId);
    if (response.turn.id !== turnId.toLowerCase() || response.result.runId !== response.run.id)
      throw unavailable();
    return response;
  }
  async source(actor: string, matter: string, id: string, turnId: string, documentId: string) {
    const ownedTurn = await this.getTurn(actor, matter, id, turnId);
    const response = await this.options.store.source(actor, matter, id, turnId, documentId);
    if (!response) throw unavailable();
    assertContract('matter-conversation-source-envelope', response);
    if (
      response.conversationId !== id.toLowerCase() ||
      response.turnId !== turnId.toLowerCase() ||
      response.source.matterId !== matter.toLowerCase() ||
      response.source.document.id !== documentId.toLowerCase() ||
      response.source.ownerId !== ownedTurn.run.id ||
      response.planSha256 !== ownedTurn.plan.planSha256 ||
      !sameMatterAssistantValue(response.source.sources, ownedTurn.run.sources)
    )
      throw unavailable();
    return response;
  }
}
