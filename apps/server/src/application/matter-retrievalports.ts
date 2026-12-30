import type {
  CreateMatterRetrievalPlanInput,
  MatterRetrievalPlan,
} from '@open-legal-workbench/contracts';
export class MatterRetrievalError extends Error {
  constructor(
    readonly code: 'RETRIEVAL_CONFLICT' | 'RETRIEVAL_NOT_READY' | 'RETRIEVAL_UNAVAILABLE',
  ) {
    super(code);
    this.name = 'MatterRetrievalError';
  }
}
export interface MatterRetrievalPlanStore {
  create(
    actor: string,
    matter: string,
    input: CreateMatterRetrievalPlanInput,
  ): Promise<{ plan: MatterRetrievalPlan; replay: boolean } | null>;
  get(actor: string, matter: string, plan: string): Promise<MatterRetrievalPlan | null>;
}
