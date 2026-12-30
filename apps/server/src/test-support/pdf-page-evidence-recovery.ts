/** Authored storage/metadata recovery proof only: original identity bytes are not a parsed PDF. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type {
  DocumentVersion,
  ExtractionVersion,
  PdfPageMap,
} from '@open-legal-workbench/contracts';
import type {
  WorkbenchRepository,
  StoreDocumentInput,
} from '../infrastructure/postgres/repository.js';
import type {
  PdfPageEvidenceRepository,
  StorePdfDocumentInput,
} from '../infrastructure/postgres/pdf-page-evidence-repository.js';
import type * as Evidence from '../modules/evidence/index.js';

export interface PdfRecoveryRuntime {
  readonly sources: Pick<
    WorkbenchRepository,
    'storeDocument' | 'getDocument' | 'getOriginalBytes' | 'storeEvidence' | 'getEvidence'
  >;
  readonly pdf: Pick<PdfPageEvidenceRepository, 'storeDocument' | 'get'>;
  readonly evidence: Pick<
    typeof Evidence,
    'createSourceSpan' | 'pdfPageMapDigest' | 'projectPdfSourceSpan'
  >;
  readonly outbox: (id: string) => Promise<readonly unknown[]>;
}
export interface PdfRecoverySubject {
  readonly actorId: string;
  readonly matterId: string;
  readonly noGrantActorId: string;
}
export interface LegacyPdfRecoveryProof {
  readonly documentVersionId: string;
  readonly extractionVersionId: string;
  readonly originalSha256: string;
  readonly textSha256: string;
}
export interface PdfPageEvidenceRecoveryProof extends PdfRecoverySubject {
  readonly legacy: LegacyPdfRecoveryProof | null;
  readonly documentVersionId: string;
  readonly extractionVersionId: string;
  readonly originalSha256: string;
  readonly textSha256: string;
  readonly mapId: string;
  readonly mapSha256: string;
  readonly configurationSha256: string;
  readonly spanId: string;
  readonly spanSha256: string;
  readonly outboxSha256: string;
}

/** Called under the genuine23 owner before migration24; never invent a map for this historical row. */
export async function createLegacyPdfRecovery(
  sources: Pick<WorkbenchRepository, 'storeDocument'>,
  subject: Pick<PdfRecoverySubject, 'actorId' | 'matterId'>,
): Promise<LegacyPdfRecoveryProof> {
  const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
  const originalBytes = Buffer.from('Owned historical unmapped PDF identity; not parser truth.');
  const createdAt = '2026-11-05T00:00:00Z';
  const documentVersion: DocumentVersion = {
    schemaVersion: 1,
    id: randomUUID(),
    matterId: subject.matterId,
    contentSha256: sha(originalBytes),
    mediaType: 'application/pdf',
    byteLength: originalBytes.length,
    createdAt,
  };
  const text = 'Owned legacy canonical text Éire 😀.';
  const extractionVersion: ExtractionVersion = {
    schemaVersion: 1,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText: text,
    textSha256: sha(text),
    textEncoding: 'utf-8',
    extractorId: 'owned-legacy-unmapped',
    extractorVersion: '0.0.0',
    configurationSha256: sha('owned legacy configuration identity'),
    createdAt,
  };
  const input: StoreDocumentInput = {
    documentVersion,
    extractionVersion,
    originalBytes,
    filename: 'owned-unmapped-identity.pdf',
    warnings: ['Owned storage fixture, not parser truth.'],
  };
  await sources.storeDocument(subject.actorId, subject.matterId, input);
  return {
    documentVersionId: documentVersion.id,
    extractionVersionId: extractionVersion.id,
    originalSha256: documentVersion.contentSha256,
    textSha256: extractionVersion.textSha256,
  };
}

export async function exercisePdfPageEvidenceRecovery(
  runtime: PdfRecoveryRuntime,
  subject: PdfRecoverySubject,
  legacy: LegacyPdfRecoveryProof | null,
  configurationCanonicalJson: string,
): Promise<PdfPageEvidenceRecoveryProof> {
  const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
  const originalBytes = Buffer.from(
    'Owned new PDF storage identity; authored text/map, not parser truth.',
  );
  const createdAt = '2026-11-05T00:00:00Z';
  const texts = ['Owned page one.', 'Éire e\u0301 😀 exact retained quote.', ''];
  const normalizedText = texts.join('\n');
  const documentVersion: DocumentVersion = {
    schemaVersion: 1,
    id: randomUUID(),
    matterId: subject.matterId,
    contentSha256: sha(originalBytes),
    mediaType: 'application/pdf',
    byteLength: originalBytes.length,
    createdAt,
  };
  const extractionVersion: ExtractionVersion = {
    schemaVersion: 1,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText,
    textSha256: sha(normalizedText),
    textEncoding: 'utf-8',
    extractorId: 'open-legal-workbench-pypdf-native-text',
    extractorVersion: (JSON.parse(configurationCanonicalJson) as { extractorVersion: string })
      .extractorVersion,
    configurationSha256: sha(configurationCanonicalJson),
    createdAt,
  };
  let startByte = 0;
  const pages: PdfPageMap['pages'] = texts.map((text, index) => {
    const endByte = startByte + Buffer.byteLength(text, 'utf8');
    const page = {
      page: index + 1,
      startByte,
      endByte,
      textSha256: sha(text),
      state: text.trim().length ? ('text-present' as const) : ('no-extractable-text' as const),
      warnings: [],
    };
    startByte = endByte + 1;
    return page;
  });
  const body: Omit<PdfPageMap, 'sha256'> = {
    schemaVersion: 1,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    extractionVersionId: extractionVersion.id,
    extractionTextSha256: extractionVersion.textSha256,
    extractorId: extractionVersion.extractorId,
    extractorVersion: extractionVersion.extractorVersion,
    configurationSha256: extractionVersion.configurationSha256,
    representationProfile: 'pdf-exact-page-text-lf-v1',
    offsetUnit: 'utf8-byte',
    pageCount: pages.length,
    pages,
    createdAt,
  };
  const pageMap = { ...body, sha256: runtime.evidence.pdfPageMapDigest(body, sha) };
  const input: StorePdfDocumentInput = {
    documentVersion,
    extractionVersion,
    originalBytes,
    filename: 'owned-page-map-identity.pdf',
    warnings: ['Owned metadata/storage fixture only.'],
    pageMap,
    configurationCanonicalJson,
  };
  const stored = await runtime.pdf.storeDocument(subject.actorId, subject.matterId, input);
  assert.equal(stored.pageEvidence.pageMap.sha256, pageMap.sha256);
  const quoteStart = Buffer.byteLength(texts[0]! + '\n', 'utf8');
  const span = await runtime.sources.storeEvidence(
    subject.actorId,
    subject.matterId,
    documentVersion.id,
    runtime.evidence.createSourceSpan(
      {
        id: randomUUID(),
        documentVersion,
        extractionVersion,
        startByte: quoteStart,
        endByte: quoteStart + Buffer.byteLength('Éire e\u0301 😀', 'utf8'),
        createdAt,
      },
      sha,
    ),
  );
  const outbox = await runtime.outbox(documentVersion.id);
  assert.equal(outbox.length, 1);
  return {
    ...subject,
    legacy,
    documentVersionId: documentVersion.id,
    extractionVersionId: extractionVersion.id,
    originalSha256: documentVersion.contentSha256,
    textSha256: extractionVersion.textSha256,
    mapId: pageMap.id,
    mapSha256: pageMap.sha256,
    configurationSha256: extractionVersion.configurationSha256,
    spanId: span.id,
    spanSha256: span.quoteSha256,
    outboxSha256: sha(JSON.stringify(outbox)),
  };
}

export async function verifyPdfPageEvidenceRecovery(
  runtime: PdfRecoveryRuntime,
  proof: PdfPageEvidenceRecoveryProof,
  expectedAccess = true,
): Promise<void> {
  const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
  const { actorId, matterId, documentVersionId: id, extractionVersionId: extractionId } = proof;
  const map = await runtime.pdf.get(actorId, matterId, id, extractionId);
  const source = await runtime.sources.getDocument(actorId, matterId, id);
  const bytes = await runtime.sources.getOriginalBytes(actorId, matterId, id);
  const span = await runtime.sources.getEvidence(actorId, matterId, id, proof.spanId);
  if (!expectedAccess) {
    assert.equal(map, null);
    assert.equal(source, null);
    assert.equal(bytes, null);
    assert.equal(span, null);
    return;
  }
  assert.ok(map && source && bytes && span);
  assert.equal(sha(bytes), proof.originalSha256);
  assert.equal(source.extractionVersion.id, extractionId);
  assert.equal(source.extractionVersion.textSha256, proof.textSha256);
  assert.equal(map.pageMap.id, proof.mapId);
  assert.equal(map.pageMap.sha256, proof.mapSha256);
  assert.equal(map.configurationSha256, proof.configurationSha256);
  assert.equal(sha(map.configurationCanonicalJson), proof.configurationSha256);
  assert.equal(map.pageMap.pages[2]!.startByte, map.pageMap.pages[2]!.endByte);
  assert.equal(span.quote, 'Éire e\u0301 😀');
  assert.equal(span.quoteSha256, proof.spanSha256);
  const projectionMap: PdfPageMap = {
    ...map.pageMap,
    pages: map.pageMap.pages.map((page) => ({ ...page, warnings: [...page.warnings] })),
  };
  assert.deepEqual(
    runtime.evidence.projectPdfSourceSpan(
      {
        documentVersion: source.documentVersion,
        extractionVersion: source.extractionVersion,
        span,
        pageMap: projectionMap,
        limits: { maxPages: 128, maxTextBytes: 2 * 1024 * 1024 },
      },
      sha,
    ).pages,
    [2],
  );
  assert.equal(sha(JSON.stringify(await runtime.outbox(id))), proof.outboxSha256);
  assert.equal(await runtime.pdf.get(proof.noGrantActorId, matterId, id, extractionId), null);
  assert.equal(await runtime.sources.getOriginalBytes(proof.noGrantActorId, matterId, id), null);
  assert.equal(
    await runtime.sources.getEvidence(proof.noGrantActorId, matterId, id, proof.spanId),
    null,
  );
  if (proof.legacy) {
    const legacySource = await runtime.sources.getDocument(
      actorId,
      matterId,
      proof.legacy.documentVersionId,
    );
    const legacyBytes = await runtime.sources.getOriginalBytes(
      actorId,
      matterId,
      proof.legacy.documentVersionId,
    );
    assert.ok(legacySource && legacyBytes);
    assert.equal(sha(legacyBytes), proof.legacy.originalSha256);
    assert.equal(legacySource.extractionVersion.textSha256, proof.legacy.textSha256);
    assert.equal(
      await runtime.pdf.get(
        actorId,
        matterId,
        proof.legacy.documentVersionId,
        proof.legacy.extractionVersionId,
      ),
      null,
    );
  }
}
