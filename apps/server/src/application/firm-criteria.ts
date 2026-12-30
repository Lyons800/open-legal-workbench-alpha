import type {
  AdoptFirmCriteriaInput,
  PublishFirmCriteriaInput,
  PublishFirmCriteriaVersionInput,
  WithdrawFirmCriteriaInput,
} from '@open-legal-workbench/contracts';
import type { FirmCriteriaStore } from './firm-criteriaports.js';
import { ApplicationError } from './workbench.js';
import { LibraryReadUnavailable } from './review-tableports.js';
function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined)
    throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
  return value;
}
export class FirmCriteria {
  constructor(private readonly dependencies: { readonly store: FirmCriteriaStore }) {}
  async list(actor: string) {
    try {
      return required(await this.dependencies.store.list(actor));
    } catch (error) {
      if (error instanceof LibraryReadUnavailable)
        throw new ApplicationError(
          'UNAVAILABLE',
          503,
          'The Library is temporarily unavailable. Refresh to check current access.',
        );
      throw error;
    }
  }
  async get(actor: string, id: string) {
    return { firmCriteria: required(await this.dependencies.store.get(actor, id)) };
  }
  async publish(actor: string, input: PublishFirmCriteriaInput) {
    return required(await this.dependencies.store.publish(actor, input));
  }
  async publishVersion(actor: string, id: string, input: PublishFirmCriteriaVersionInput) {
    return required(await this.dependencies.store.publishVersion(actor, id, input));
  }
  async withdraw(actor: string, id: string, input: WithdrawFirmCriteriaInput) {
    return required(await this.dependencies.store.withdraw(actor, id, input));
  }
  async adopt(actor: string, matter: string, input: AdoptFirmCriteriaInput) {
    return required(await this.dependencies.store.adopt(actor, matter, input));
  }
  async adoptionOrigin(actor: string, matter: string, set: string) {
    const result = await this.dependencies.store.adoptionOrigin(actor, matter, set);
    if (result === undefined)
      throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
    return { origin: result };
  }
}
