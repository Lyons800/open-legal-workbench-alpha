import {
  assertContract,
  candidateComparisonHashPayload,
  candidateObservationHashPayload,
  type CandidateComparison,
  type CandidateComparisonBinding,
  type CandidateInspection,
  type CandidateObservation,
  type CreateCandidateObservationInput,
  type DocumentVersion,
  type EditProposal,
  type EditProposalVersion,
  type ExtractionVersion,
} from '@open-legal-workbench/contracts';
import { candidateCanonical, CANDIDATE_MAX_BYTES } from '../document-candidates/index.js';
import { resolveEvidence, type Sha256 } from '../evidence/index.js';

export const CANDIDATE_COMPARISON_MAX_TEXT_BYTES = 2_097_152;
export const CANDIDATE_COMPARISON_EXTRACTOR_ID = 'open-legal-workbench-stdlib-text';
export const CANDIDATE_COMPARISON_EXTRACTOR_VERSION = '1.0.0';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export class CandidateComparisonError extends Error {
  constructor(
    readonly code:
      | 'INVALID_CANDIDATE_COMPARISON'
      | 'CANDIDATE_COMPARISON_CHANGED'
      | 'INVALID_CANDIDATE_OBSERVATION',
  ) {
    super(code);
    this.name = 'CandidateComparisonError';
  }
}
const fail = (): never => {
  throw new CandidateComparisonError('INVALID_CANDIDATE_COMPARISON');
};

export interface CandidateComparisonSource {
  readonly inspection: CandidateInspection;
  readonly run: {
    readonly id: string;
    readonly matterId: string;
    readonly reviewId: string;
    readonly inputSetSha256: string;
    readonly proposalVersionId: string;
    readonly proposalContentVersion: number;
    readonly selectedTextSha256: string;
    readonly startByte: number;
    readonly endByte: number;
    readonly manifestSha256: string;
  };
  readonly proposal: EditProposal;
  readonly version: EditProposalVersion;
  readonly documentVersion: DocumentVersion;
  readonly extractionVersion: ExtractionVersion;
  readonly originalWarnings: readonly string[];
  readonly finalBytes: Uint8Array;
}

export interface CandidateComparisonExtraction {
  readonly normalizedText: string;
  readonly warnings: readonly string[];
  readonly extractorId: string;
  readonly extractorVersion: string;
  readonly configurationSha256: string;
  readonly sourceSha256: string;
}

function hash(bytes: Uint8Array, sha256: Sha256): string {
  const digest = sha256(bytes);
  if (!/^[a-f0-9]{64}$/.test(digest)) fail();
  return digest;
}

function textBytes(text: string, maximum = CANDIDATE_COMPARISON_MAX_TEXT_BYTES): Uint8Array {
  if (!text.isWellFormed() || text.includes('\0')) fail();
  const bytes = encoder.encode(text);
  if (bytes.length > maximum || decoder.decode(bytes) !== text) fail();
  return bytes;
}

/** Matches the original-ingestion representation without making its result a layout projection. */
export function candidateComparisonConfigurationSha256(sha256: Sha256): string {
  return hash(
    encoder.encode(
      JSON.stringify({
        schemaVersion: 1,
        mediaType: DOCX,
        representation: 'accepted-main-body-text',
        lineEndings: 'lf',
      }),
    ),
    sha256,
  );
}

function expectedText(comparison: CandidateComparison, sha256: Sha256): Uint8Array {
  const { binding: b } = comparison;
  const original = textBytes(comparison.originalText);
  const passage = textBytes(comparison.originalPassage);
  const replacement = textBytes(comparison.replacementText, 16_384);
  if (
    !passage.length ||
    !replacement.length ||
    b.startByte >= b.endByte ||
    b.endByte > original.length ||
    hash(original, sha256) !== b.extractionTextSha256 ||
    hash(passage, sha256) !== b.selectedTextSha256 ||
    hash(replacement, sha256) !== b.replacementSha256
  )
    fail();
  try {
    // Fatal decoding checks both half-open offsets, including the prefix and suffix boundaries.
    decoder.decode(original.subarray(0, b.startByte));
    if (decoder.decode(original.subarray(b.startByte, b.endByte)) !== comparison.originalPassage)
      fail();
    decoder.decode(original.subarray(b.endByte));
  } catch {
    return fail();
  }
  const length = original.length - (b.endByte - b.startByte) + replacement.length;
  if (length > CANDIDATE_COMPARISON_MAX_TEXT_BYTES) fail();
  const expected = new Uint8Array(length);
  expected.set(original.subarray(0, b.startByte));
  expected.set(replacement, b.startByte);
  expected.set(original.subarray(b.endByte), b.startByte + replacement.length);
  return expected;
}

function comparisonDigest(comparison: CandidateComparison, sha256: Sha256): string {
  return hash(encoder.encode(candidateComparisonHashPayload(comparison)), sha256);
}

/** Reconstruct frozen content and identities; never reinterpret an old observation under a new parser. */
export function validateCandidateComparison(
  comparison: CandidateComparison,
  sha256: Sha256,
): CandidateComparison {
  assertContract('candidate-comparison', comparison);
  const observed = textBytes(comparison.observedText);
  const expected = expectedText(comparison, sha256);
  if (
    comparison.extractor.configurationSha256 !== candidateComparisonConfigurationSha256(sha256) ||
    comparison.expectedTextSha256 !== hash(expected, sha256) ||
    comparison.observedTextSha256 !== hash(observed, sha256) ||
    comparison.textMatches !== (decoder.decode(expected) === comparison.observedText) ||
    comparison.binding.comparisonSha256 !== comparisonDigest(comparison, sha256)
  )
    fail();
  return structuredClone(comparison);
}

/** Validate authorized immutable source material and an independently extracted final document. */
export function buildCandidateComparison(
  source: CandidateComparisonSource,
  extraction: CandidateComparisonExtraction,
  sha256: Sha256,
): CandidateComparison {
  const {
    inspection: i,
    run,
    proposal: p,
    version: v,
    documentVersion: d,
    extractionVersion: e,
  } = source;
  assertContract('candidate-inspection', i);
  assertContract('edit-proposal', p);
  assertContract('edit-proposal-version', v);
  resolveEvidence({ documentVersion: d, extractionVersion: e, span: p.target }, sha256);
  const finalBytes = source.finalBytes;
  if (
    !(finalBytes instanceof Uint8Array) ||
    !finalBytes.length ||
    finalBytes.length > CANDIDATE_MAX_BYTES ||
    finalBytes.length !== i.finalByteLength ||
    hash(finalBytes, sha256) !== i.finalSha256 ||
    i.runId !== run.id ||
    i.manifestSha256 !== run.manifestSha256 ||
    i.originalSha256 !== d.contentSha256 ||
    d.mediaType !== DOCX ||
    d.matterId !== run.matterId ||
    p.reviewId !== run.reviewId ||
    v.reviewId !== run.reviewId ||
    v.proposalId !== p.id ||
    v.id !== run.proposalVersionId ||
    v.contentVersion !== run.proposalContentVersion ||
    v.inputSetSha256 !== run.inputSetSha256 ||
    p.inputSetSha256 !== run.inputSetSha256 ||
    p.target.startByte !== run.startByte ||
    p.target.endByte !== run.endByte ||
    p.target.quoteSha256 !== run.selectedTextSha256 ||
    e.extractorId !== CANDIDATE_COMPARISON_EXTRACTOR_ID ||
    e.extractorVersion !== CANDIDATE_COMPARISON_EXTRACTOR_VERSION ||
    e.configurationSha256 !== candidateComparisonConfigurationSha256(sha256) ||
    extraction.extractorId !== CANDIDATE_COMPARISON_EXTRACTOR_ID ||
    extraction.extractorVersion !== CANDIDATE_COMPARISON_EXTRACTOR_VERSION ||
    extraction.configurationSha256 !== candidateComparisonConfigurationSha256(sha256)
  )
    fail();
  const binding: CandidateComparisonBinding = {
    matterId: run.matterId,
    reviewId: run.reviewId,
    runId: run.id,
    candidateId: i.candidateId,
    manifestSha256: run.manifestSha256,
    receiptSha256: i.receiptSha256,
    finalSha256: i.finalSha256,
    finalByteLength: i.finalByteLength,
    proposalId: p.id,
    proposalVersionId: v.id,
    proposalContentVersion: v.contentVersion,
    inputSetSha256: run.inputSetSha256,
    documentVersionId: d.id,
    documentContentSha256: d.contentSha256,
    extractionVersionId: e.id,
    extractionTextSha256: e.textSha256,
    selectedTextSha256: run.selectedTextSha256,
    replacementSha256: v.replacementSha256,
    startByte: run.startByte,
    endByte: run.endByte,
    comparisonSha256: '0'.repeat(64),
  };
  const comparison: CandidateComparison = {
    schemaVersion: 1,
    binding,
    scope: 'normalized-text-only',
    approval: 'unapproved',
    originalText: e.normalizedText,
    originalPassage: p.target.quote,
    replacementText: v.replacementText,
    observedText: extraction.normalizedText,
    expectedTextSha256: '0'.repeat(64),
    observedTextSha256: hash(textBytes(extraction.normalizedText), sha256),
    textMatches: false,
    originalWarnings: [...source.originalWarnings],
    observedWarnings: [...extraction.warnings],
    extractor: {
      id: CANDIDATE_COMPARISON_EXTRACTOR_ID,
      version: CANDIDATE_COMPARISON_EXTRACTOR_VERSION,
      configurationSha256: extraction.configurationSha256,
      sourceSha256: extraction.sourceSha256,
    },
  };
  const expected = expectedText(comparison, sha256);
  comparison.expectedTextSha256 = hash(expected, sha256);
  comparison.textMatches = decoder.decode(expected) === comparison.observedText;
  binding.comparisonSha256 = comparisonDigest(comparison, sha256);
  return validateCandidateComparison(comparison, sha256);
}

/** Stable retry arguments; the operation UUID identifies intent and is deliberately excluded. */
export function candidateObservationSubmissionSha256(
  input: CreateCandidateObservationInput,
  sha256: Sha256,
): string {
  assertContract('create-candidate-observation-input', input);
  return hash(encoder.encode(candidateObservationHashPayload(input)), sha256);
}

/** The caller supplies server attribution and performs current authorization in its transaction. */
export function createCandidateObservation(
  comparison: CandidateComparison,
  input: CreateCandidateObservationInput,
  author: { id: string; principalId: string; createdByName: string; createdAt: string },
  sha256: Sha256,
): CandidateObservation {
  validateCandidateComparison(comparison, sha256);
  assertContract('create-candidate-observation-input', input);
  if (candidateCanonical(input.binding) !== candidateCanonical(comparison.binding))
    throw new CandidateComparisonError('CANDIDATE_COMPARISON_CHANGED');
  if (
    !input.notes.isWellFormed() ||
    input.notes.includes('\0') ||
    !author.createdByName.isWellFormed() ||
    author.createdByName.includes('\0') ||
    (input.disposition === 'needs-attention' && !input.notes.trim()) ||
    (input.disposition === 'matches-proposal' && !comparison.textMatches)
  )
    throw new CandidateComparisonError('INVALID_CANDIDATE_OBSERVATION');
  const result: CandidateObservation = {
    schemaVersion: 1,
    id: author.id,
    operationId: input.operationId,
    createdBy: author.principalId,
    createdByName: author.createdByName,
    createdAt: author.createdAt,
    submissionSha256: candidateObservationSubmissionSha256(input, sha256),
    binding: { ...comparison.binding },
    disposition: input.disposition,
    notes: input.notes,
    scope: 'normalized-text-only',
    approval: 'unapproved',
  };
  assertContract('candidate-observation', result);
  return structuredClone(result);
}

export function validateCandidateObservation(
  comparison: CandidateComparison,
  record: CandidateObservation,
  sha256: Sha256,
): CandidateObservation {
  assertContract('candidate-observation', record);
  const expected = createCandidateObservation(
    comparison,
    {
      operationId: record.operationId,
      binding: record.binding,
      disposition: record.disposition,
      notes: record.notes,
    },
    {
      id: record.id,
      principalId: record.createdBy,
      createdByName: record.createdByName,
      createdAt: record.createdAt,
    },
    sha256,
  );
  if (candidateCanonical(record) !== candidateCanonical(expected))
    throw new CandidateComparisonError('INVALID_CANDIDATE_OBSERVATION');
  return expected;
}
