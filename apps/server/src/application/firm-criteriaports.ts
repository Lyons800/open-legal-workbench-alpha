import type {
  AdoptFirmCriteriaInput,
  FirmCriteriaAdoption,
  FirmCriteriaAdoptionMutation,
  FirmCriteriaDetail,
  FirmCriteriaList,
  FirmCriteriaMutation,
  PublishFirmCriteriaInput,
  PublishFirmCriteriaVersionInput,
  WithdrawFirmCriteriaInput,
} from '@open-legal-workbench/contracts';
export class FirmCriteriaConflict extends Error {
  constructor() {
    super('FIRM_CRITERIA_CONFLICT');
    this.name = 'FirmCriteriaConflict';
  }
}
export interface FirmCriteriaStore {
  list(actor: string): Promise<FirmCriteriaList | null>;
  get(actor: string, id: string): Promise<FirmCriteriaDetail | null>;
  publish(actor: string, input: PublishFirmCriteriaInput): Promise<FirmCriteriaMutation | null>;
  publishVersion(
    actor: string,
    id: string,
    input: PublishFirmCriteriaVersionInput,
  ): Promise<FirmCriteriaMutation | null>;
  withdraw(
    actor: string,
    id: string,
    input: WithdrawFirmCriteriaInput,
  ): Promise<FirmCriteriaMutation | null>;
  adopt(
    actor: string,
    matter: string,
    input: AdoptFirmCriteriaInput,
  ): Promise<FirmCriteriaAdoptionMutation | null>;
  adoptionOrigin(
    actor: string,
    matter: string,
    set: string,
  ): Promise<FirmCriteriaAdoption | null | undefined>;
}
