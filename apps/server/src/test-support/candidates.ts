import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type pg from 'pg';
import type {
  CandidateOutput,
  CandidateWork,
  PrepareCandidateInput,
} from '../application/candidateports.js';
import { DOCX_MEDIA_TYPE, extractDocument } from '../infrastructure/documents/extractor.js';
import { createSourceSpan } from '../modules/evidence/index.js';
import { createModelReviewFixture } from './model-review.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = (text: string) => sha256(Buffer.from(text));

/** Synthetic journal evidence only; it deliberately performs no DOCX mutation or validation. */
export function createSyntheticCandidateOutput(work: CandidateWork): CandidateOutput {
  const rawBytes = Buffer.from('Owned synthetic raw journal bytes');
  const finalBytes = Buffer.from('Owned synthetic final journal bytes');
  return {
    rawBytes,
    finalBytes,
    receipt: {
      schemaVersion: 1,
      adapter: 'confined-literal-candidate-v1',
      requestSha256: work.manifestSha256,
      profileConfigurationSha256: work.manifest.profile.configurationSha256,
      originalSha256: work.manifest.request.documentContentSha256,
      rawSha256: sha256(rawBytes),
      rawByteLength: rawBytes.length,
      finalSha256: sha256(finalBytes),
      finalByteLength: finalBytes.length,
      sourceProjectionSha256: digest('Owned synthetic projection'),
      extractionTextSha256: work.manifest.request.extractionTextSha256,
      proposalVersionId: work.manifest.proposalVersionId,
      validatorSourceSha256: work.manifest.profile.validatorSourceSha256,
      proof: {
        status: 'validated',
        artifactApproved: false,
        wordCompatibilityVerified: false,
        originalUnchanged: true,
        finalValidation: { status: 'passed' },
        rawCandidateSha256: sha256(rawBytes),
        finalCandidateSha256: sha256(finalBytes),
        privateHandlesRetained: false,
        productCandidateCommitted: false,
      },
    },
  };
}

/** Owned journal inputs use the real parser, exercise no candidate engine, and establish no fidelity or model quality. */
export async function createCandidateFixture(owner: pg.Pool, application: pg.Pool) {
  const f = await createModelReviewFixture(owner, application);
  const bytes = new Uint8Array(
    readFileSync(
      new URL('../../../../experiments/document-engines/fixtures/01-plain.docx', import.meta.url),
    ),
  );
  const extracted = await extractDocument(bytes, DOCX_MEDIA_TYPE);
  const createdAt = new Date().toISOString();
  const documentVersion = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    matterId: f.matter.id,
    contentSha256: sha256(bytes),
    byteLength: bytes.byteLength,
    mediaType: DOCX_MEDIA_TYPE,
    createdAt,
  };
  const extractionVersion = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText: extracted.normalizedText,
    textSha256: digest(extracted.normalizedText),
    textEncoding: 'utf-8' as const,
    extractorId: extracted.extractorId,
    extractorVersion: extracted.extractorVersion,
    configurationSha256: digest(
      JSON.stringify({
        schemaVersion: 1,
        mediaType: DOCX_MEDIA_TYPE,
        representation: 'accepted-main-body-text',
        lineEndings: 'lf',
      }),
    ),
    createdAt,
  };
  const workbench = new WorkbenchRepository(application);
  await workbench.storeDocument(f.principal.id, f.matter.id, {
    documentVersion,
    extractionVersion,
    filename: 'Owned durable candidate.docx',
    warnings: extracted.warnings,
    originalBytes: bytes,
  });
  const reviews = new ReviewRepository(application);
  const { review } = await reviews.create(f.principal.id, f.matter.id, {
    title: 'Owned durable candidate review',
    documentIds: [documentVersion.id, f.sources[1].documentVersionId],
  });
  const span = createSourceSpan(
    { id: randomUUID(), documentVersion, extractionVersion, startByte: 0, endByte: 5, createdAt },
    sha256,
  );
  await workbench.storeEvidence(f.principal.id, f.matter.id, documentVersion.id, span);
  const finding = await reviews.addFinding(f.principal.id, f.matter.id, review.id, {
    expectedRevision: 0,
    title: 'Owned candidate finding',
    details: 'Synthetic bounded change.',
    spanIds: [span.id],
  });
  assert.ok(finding);
  const proposal = await reviews.createProposal(f.principal.id, f.matter.id, review.id, {
    operationId: randomUUID(),
    expectedRevision: 1,
    findingId: finding.findings[0]!.id,
    spanId: span.id,
    replacementText: 'Owned replacement 😀',
    rationale: 'Owned candidate journal test.',
  });
  assert.ok(proposal);
  const input: PrepareCandidateInput = {
    operationId: randomUUID(),
    proposalId: proposal.receipt.proposalId,
    proposalContentVersion: 1,
    expectedReviewRevision: proposal.workspace.review.revision,
    inputSetSha256: review.inputSetSha256,
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    extractionVersionId: extractionVersion.id,
    extractionTextSha256: extractionVersion.textSha256,
    replacementSha256: digest(proposal.workspace.versions[0]!.replacementText),
  };
  return { ...f, review, input, proposal, documentVersion, extractionVersion, bytes };
}
