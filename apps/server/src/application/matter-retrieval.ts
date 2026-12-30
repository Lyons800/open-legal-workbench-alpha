import {
  assertContract,
  type CreateMatterRetrievalPlanInput,
  type CreateMatterRetrievalRunInput,
  type MatterAssistantPreflight,
  type MatterRetrievalPlan,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import { retrievalContextSources } from '../modules/matter-assistant/index.js';
import type { MatterAssistantStore } from './matter-assistantports.js';
import { MatterRetrievalError, type MatterRetrievalPlanStore } from './matter-retrievalports.js';
import { ApplicationError } from './workbench.js';
const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
export class MatterRetrieval {
  constructor(
    private readonly options: {
      readonly plans: MatterRetrievalPlanStore;
      readonly runs: MatterAssistantStore;
      readonly profiles: readonly ConfiguredProcessor[];
      readonly availableDispatchers: ReadonlySet<string>;
    },
  ) {}
  async createPlan(actor: string, matter: string, input: CreateMatterRetrievalPlanInput) {
    assertContract('create-matter-retrieval-plan-input', input);
    const response = await this.options.plans.create(actor, matter, input);
    if (!response) throw unavailable();
    return response;
  }
  async plan(actor: string, matter: string, id: string) {
    const plan = await this.options.plans.get(actor, matter, id);
    if (!plan) throw unavailable();
    return { plan, replay: false };
  }
  private async readyPlan(actor: string, matter: string, id: string) {
    const { plan } = await this.plan(actor, matter, id);
    if (plan.outcome !== 'ready') throw new MatterRetrievalError('RETRIEVAL_NOT_READY');
    return plan;
  }
  async preflight(actor: string, matter: string, id: string) {
    const plan = await this.readyPlan(actor, matter, id),
      sources = retrievalContextSources(plan);
    const snapshot = await this.options.runs.preflight(
      actor,
      matter,
      sources,
      this.options.profiles,
      plan,
    );
    if (!snapshot) throw unavailable();
    const preflight: MatterAssistantPreflight = {
      matterId: matter,
      sources,
      executionEnabled: this.options.profiles.some((p) =>
        this.options.availableDispatchers.has(p.id),
      ),
      profiles: this.options.profiles.map((profile) => {
        const available =
          this.options.availableDispatchers.has(profile.id) && Boolean(profile.reviewBudget);
        const processingAllowed =
          available &&
          snapshot.processing.some(
            (p) =>
              p.profileId === profile.id &&
              p.configurationSha256 === profile.configurationSha256 &&
              p.allowed,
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
    assertContract('matter-assistant-preflight', preflight);
    return { plan, preflight };
  }
  async submit(actor: string, matter: string, raw: CreateMatterRetrievalRunInput) {
    assertContract('create-matter-retrieval-run-input', raw);
    const plan = await this.readyPlan(actor, matter, raw.planId);
    if (plan.requestedBy !== actor.toLowerCase()) throw unavailable();
    if (raw.planSha256 !== plan.planSha256) throw new MatterRetrievalError('RETRIEVAL_CONFLICT');
    const input = {
      runId: raw.runId,
      operationId: raw.operationId,
      profileId: raw.profileId,
      configurationSha256: raw.configurationSha256,
      question: plan.question,
      sources: retrievalContextSources(plan),
    };
    const replay = await this.options.runs.replaySubmit(actor, matter, input, plan);
    if (!replay) throw unavailable();
    if (replay.run) return { ...replay, run: replay.run, plan };
    const profile = this.options.profiles.find((p) => p.id === raw.profileId);
    if (profile && profile.configurationSha256 !== raw.configurationSha256)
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
    const response = await this.options.runs.submit(actor, matter, input, profile, plan);
    if (!response) throw unavailable();
    return { ...response, plan };
  }
  private async runPlan(actor: string, matter: string, run: string): Promise<MatterRetrievalPlan> {
    const plan = await this.options.runs.getRetrievalPlan?.(actor, matter, run);
    if (!plan) throw unavailable();
    return plan;
  }
  async list(actor: string, matter: string) {
    const items = await this.options.runs.listRetrieved?.(actor, matter);
    if (!items) throw unavailable();
    return { matterId: matter, items };
  }
  async get(actor: string, matter: string, id: string) {
    const run = await this.options.runs.get(actor, matter, id, true),
      plan = await this.runPlan(actor, matter, id);
    if (!run) throw unavailable();
    return { run, plan, replay: false };
  }
  async cancel(actor: string, matter: string, id: string, input: unknown) {
    assertContract('cancel-matter-assistant-input', input);
    const response = await this.options.runs.cancel(actor, matter, id, input.operationId, true),
      plan = await this.runPlan(actor, matter, id);
    if (!response) throw unavailable();
    return { ...response, plan };
  }
  async result(actor: string, matter: string, id: string) {
    const result = await this.options.runs.getResult(actor, matter, id, true),
      response = await this.get(actor, matter, id);
    if (!result) throw unavailable();
    return { run: response.run, plan: response.plan, result };
  }
  async source(actor: string, matter: string, id: string, document: string) {
    const source = await this.options.runs.source(actor, matter, id, document, false, true),
      plan = await this.runPlan(actor, matter, id);
    if (!source) throw unavailable();
    return { source, planSha256: plan.planSha256 };
  }
}
