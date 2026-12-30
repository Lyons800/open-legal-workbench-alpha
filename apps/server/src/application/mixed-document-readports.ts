import type { WorkspaceContract } from '@open-legal-workbench/contracts';

export type MixedDocumentReference = Readonly<{
  kind: 'committed' | 'retained-intake';
  id: string;
}>;

export type PdfPageTarget = Readonly<{
  documentVersionId: string;
  extractionVersionId: string;
  pageMapSha256: string;
  page: number;
}>;

export class PdfPageSelectionError extends Error {}

export class MixedSourceSearchQueryError extends Error {}

export class SourceInventoryCursorError extends TypeError {
  constructor() {
    super('Invalid source inventory cursor');
  }
}

export interface MixedDocumentReadPort {
  listPageEvidence(
    actor: string,
    matter: string,
    target: PdfPageTarget,
    after?: string,
  ): Promise<WorkspaceContract<'pdf-page-evidence-list-v2'>>;
  savePageEvidence(
    actor: string,
    matter: string,
    target: PdfPageTarget,
    input: WorkspaceContract<'pdf-page-evidence-input-v2'>,
  ): Promise<WorkspaceContract<'pdf-page-evidence-response-v2'>>;
  pageEvidence(
    actor: string,
    matter: string,
    target: PdfPageTarget,
    id: string,
  ): Promise<WorkspaceContract<'pdf-page-evidence-response-v2'>>;
  search(
    actor: string,
    matter: string,
    input: WorkspaceContract<'mixed-source-search-input-v2'>,
  ): Promise<WorkspaceContract<'mixed-source-search-response-v2'>>;
  page(
    actor: string,
    matter: string,
    target: PdfPageTarget,
  ): Promise<WorkspaceContract<'pdf-page-response-v2'>>;
  list(
    actor: string,
    matter: string,
    cursor?: string | null,
  ): Promise<WorkspaceContract<'document-list-v2'>>;
  detail(
    actor: string,
    matter: string,
    reference: MixedDocumentReference,
  ): Promise<WorkspaceContract<'document-response-v2'>>;
  ingestion(
    actor: string,
    matter: string,
    id: string,
  ): Promise<WorkspaceContract<'ingestion-job-v2'>>;
  original(
    actor: string,
    matter: string,
    reference: MixedDocumentReference,
  ): Promise<WorkspaceContract<'original-bytes-response-v2'>>;
}
