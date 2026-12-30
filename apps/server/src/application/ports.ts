import type {
  CreateMatterInput,
  DocumentVersion,
  ExtractionVersion,
  Matter,
  MatterHome,
  DocumentSummary,
  Principal,
  SourceSpan,
} from '@open-legal-workbench/contracts';

export interface StoredDocument {
  readonly documentVersion: DocumentVersion;
  readonly extractionVersion: ExtractionVersion;
  readonly filename: string;
  readonly status: 'ready';
  readonly warnings: readonly string[];
  readonly createdBy: string;
}

/** All operations receive an authenticated subject and check authoritative local access. */
export interface WorkbenchStore {
  getPrincipal(principalId: string): Promise<Principal | null>;
  createMatter(principalId: string, input: CreateMatterInput & { id: string }): Promise<Matter>;
  listMatters(principalId: string): Promise<Matter[]>;
  getMatter(principalId: string, matterId: string): Promise<Matter | null>;
  matterHome(principalId: string, matterId: string): Promise<MatterHome | null>;
  storeDocument(
    principalId: string,
    matterId: string,
    input: {
      documentVersion: DocumentVersion;
      extractionVersion: ExtractionVersion;
      filename: string;
      warnings: readonly string[];
      originalBytes: Uint8Array;
    },
  ): Promise<StoredDocument>;
  listDocuments(principalId: string, matterId: string): Promise<StoredDocument[]>;
  listReviewSourceOptions(principalId: string, matterId: string): Promise<DocumentSummary[] | null>;
  getDocument(
    principalId: string,
    matterId: string,
    documentId: string,
    profile?: 'legacy',
  ): Promise<StoredDocument | null>;
  getOriginalBytes(
    principalId: string,
    matterId: string,
    documentId: string,
  ): Promise<Uint8Array | null>;
  storeEvidence(
    principalId: string,
    matterId: string,
    documentId: string,
    span: SourceSpan,
  ): Promise<SourceSpan>;
  listEvidence(
    principalId: string,
    matterId: string,
    documentId: string,
    profile?: 'legacy',
  ): Promise<SourceSpan[]>;
  getEvidence(
    principalId: string,
    matterId: string,
    documentId: string,
    spanId: string,
  ): Promise<SourceSpan | null>;
  getEvidenceBinding(
    principalId: string,
    matterId: string,
    documentId: string,
    spanId: string,
    profile?: 'legacy',
  ): Promise<{
    documentVersion: DocumentVersion;
    extractionVersion: ExtractionVersion;
    span: SourceSpan;
  } | null>;
}

export interface WorkbenchDependencies {
  readonly store: WorkbenchStore;
  readonly newId: () => string;
  readonly now: () => Date;
  readonly sha256: (bytes: Uint8Array) => string;
}
