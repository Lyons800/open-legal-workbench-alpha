import type {
  CreateFidelityReviewInput,
  FidelityReview,
  FidelityWorkspace,
  FidelityExport,
} from '@open-legal-workbench/contracts';

/** Each read, write and idempotency replay uses live subject/matter/source authority. */
export interface ExtractionFidelityStore {
  workspace(
    principalId: string,
    matterId: string,
    documentId: string,
  ): Promise<FidelityWorkspace | null>;
  export(principalId: string, matterId: string, documentId: string): Promise<FidelityExport | null>;
  submit(
    principalId: string,
    matterId: string,
    documentId: string,
    input: CreateFidelityReviewInput,
  ): Promise<FidelityReview | null>;
}
