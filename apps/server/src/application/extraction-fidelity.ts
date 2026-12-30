import type { CreateFidelityReviewInput } from '@open-legal-workbench/contracts';
import type { ExtractionFidelityStore } from './extraction-fidelityports.js';
import { ApplicationError } from './workbench.js';
const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');

export class ExtractionFidelity {
  constructor(private readonly dependencies: { readonly store: ExtractionFidelityStore }) {}
  async workspace(principalId: string, matterId: string, documentId: string) {
    const workspace = await this.dependencies.store.workspace(principalId, matterId, documentId);
    if (!workspace) throw unavailable();
    return workspace;
  }
  async export(principalId: string, matterId: string, documentId: string) {
    const snapshot = await this.dependencies.store.export(principalId, matterId, documentId);
    if (!snapshot) throw unavailable();
    return snapshot;
  }
  async submit(
    principalId: string,
    matterId: string,
    documentId: string,
    input: CreateFidelityReviewInput,
  ) {
    const record = await this.dependencies.store.submit(principalId, matterId, documentId, input);
    if (!record) throw unavailable();
    return { record };
  }
}
