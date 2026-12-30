import {
  assertContract,
  type CreateMatterInput,
  type DocumentDetail,
  type DocumentSummary,
} from '@open-legal-workbench/contracts';
import { createSourceSpan, resolveEvidence } from '../modules/evidence/index.js';
import type { StoredDocument, WorkbenchDependencies } from './ports.js';
import { requireLegacyMediaType } from './source-profile.js';

export class ApplicationError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');

function summary(stored: StoredDocument): DocumentSummary {
  const d = stored.documentVersion;
  requireLegacyMediaType(d.mediaType);
  const result = {
    id: d.id,
    matterId: d.matterId,
    filename: stored.filename,
    mediaType: d.mediaType,
    byteLength: d.byteLength,
    createdAt: d.createdAt,
    status: stored.status,
    warnings: [...stored.warnings],
  };
  assertContract('document-summary', result);
  return result;
}

function detail(stored: StoredDocument): DocumentDetail {
  const result = {
    ...summary(stored),
    documentVersion: stored.documentVersion,
    extractionVersion: stored.extractionVersion,
  };
  assertContract('document-detail', result);
  return result;
}

/** Shared application operations; transport and parser dependencies stay at the ports. */
export class Workbench {
  constructor(private readonly dependencies: WorkbenchDependencies) {}

  async listMatters(principalId: string) {
    return { matters: await this.dependencies.store.listMatters(principalId) };
  }

  async createMatter(principalId: string, input: CreateMatterInput) {
    const cleaned = { ...input, title: input.title.trim(), reference: input.reference.trim() };
    assertContract('create-matter-input', cleaned);
    return {
      matter: await this.dependencies.store.createMatter(principalId, {
        ...cleaned,
        id: this.dependencies.newId(),
      }),
    };
  }

  async matterHome(principalId: string, matterId: string) {
    const home = await this.dependencies.store.matterHome(principalId, matterId);
    if (!home) throw unavailable();
    assertContract('matter-home', home);
    return home;
  }

  private async requireMatter(principalId: string, matterId: string) {
    const matter = await this.dependencies.store.getMatter(principalId, matterId);
    if (!matter) throw unavailable();
    return matter;
  }

  private async requireDocument(principalId: string, matterId: string, documentId: string) {
    const document = await this.dependencies.store.getDocument(
      principalId,
      matterId,
      documentId,
      'legacy',
    );
    if (!document) throw unavailable();
    requireLegacyMediaType(document.documentVersion.mediaType);
    return document;
  }

  async listDocuments(principalId: string, matterId: string) {
    await this.requireMatter(principalId, matterId);
    const documents = await this.dependencies.store.listDocuments(principalId, matterId);
    return { documents: documents.map(summary) };
  }

  async listReviewSourceOptions(principalId: string, matterId: string) {
    const documents = await this.dependencies.store.listReviewSourceOptions(principalId, matterId);
    if (!documents) throw unavailable();
    return { documents };
  }

  async document(principalId: string, matterId: string, documentId: string) {
    return { document: detail(await this.requireDocument(principalId, matterId, documentId)) };
  }

  async original(principalId: string, matterId: string, documentId: string) {
    const document = await this.requireDocument(principalId, matterId, documentId);
    const bytes = await this.dependencies.store.getOriginalBytes(principalId, matterId, documentId);
    if (!bytes) throw unavailable();
    return { bytes, filename: document.filename, mediaType: document.documentVersion.mediaType };
  }

  async createEvidence(
    principalId: string,
    matterId: string,
    documentId: string,
    input: { startByte: number; endByte: number },
  ) {
    const stored = await this.requireDocument(principalId, matterId, documentId);
    const span = createSourceSpan(
      {
        ...stored,
        ...input,
        id: this.dependencies.newId(),
        createdAt: this.dependencies.now().toISOString(),
      },
      this.dependencies.sha256,
    );
    return {
      evidence: await this.dependencies.store.storeEvidence(
        principalId,
        matterId,
        documentId,
        span,
      ),
    };
  }

  async listEvidence(principalId: string, matterId: string, documentId: string) {
    await this.requireDocument(principalId, matterId, documentId);
    return {
      spans: await this.dependencies.store.listEvidence(
        principalId,
        matterId,
        documentId,
        'legacy',
      ),
    };
  }

  async evidence(principalId: string, matterId: string, documentId: string, spanId: string) {
    const binding = await this.dependencies.store.getEvidenceBinding(
      principalId,
      matterId,
      documentId,
      spanId,
      'legacy',
    );
    if (!binding) throw unavailable();
    requireLegacyMediaType(binding.documentVersion.mediaType);
    return { evidence: resolveEvidence(binding, this.dependencies.sha256).span };
  }
}
