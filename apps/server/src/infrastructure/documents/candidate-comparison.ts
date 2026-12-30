import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  candidateComparisonConfigurationSha256,
  CANDIDATE_COMPARISON_EXTRACTOR_ID,
  CANDIDATE_COMPARISON_EXTRACTOR_VERSION,
  type CandidateComparisonExtraction,
} from '../../modules/candidate-comparisons/index.js';
import { CANDIDATE_MAX_BYTES } from '../../modules/document-candidates/index.js';
import { DOCX_MEDIA_TYPE, createDocumentExtractor } from './extractor.js';
import type { ParserProfile } from './parser-sandbox.js';

const parserPath = fileURLToPath(
  new URL('../../../../../services/documents/extract.py', import.meta.url),
);
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const parserSourceSha256 = (() => {
  try {
    return sha256(readFileSync(parserPath));
  } catch {
    // Frozen comparisons do not need a parser. Its absence must not prevent API composition.
    return null;
  }
})();
const configurationSha256 = candidateComparisonConfigurationSha256(sha256);
const MAX_CONCURRENT_COMPARISONS = 2;
let activeComparisons = 0;

export class CandidateComparisonExtractionError extends Error {
  constructor() {
    super('CANDIDATE_COMPARISON_UNAVAILABLE');
    this.name = 'CandidateComparisonExtractionError';
  }
}

/**
 * Independent of the mutating engine: copied final bytes enter the existing bounded read-only
 * Python extractor. Compositions select the isolated factory; extraction is no Word layout guarantee.
 * Refuse host code drift until restart; the implementation digest identifies this observation.
 */
export function extractCandidateComparisonDocument(
  finalBytes: Uint8Array,
  finalSha256: string,
  finalByteLength: number,
): Promise<CandidateComparisonExtraction> {
  return extractComparisonWithProfile(
    finalBytes,
    finalSha256,
    finalByteLength,
    'development-subprocess-v1',
  );
}

export function createCandidateComparisonExtractor(profile: ParserProfile) {
  return (finalBytes: Uint8Array, finalSha256: string, finalByteLength: number) =>
    extractComparisonWithProfile(finalBytes, finalSha256, finalByteLength, profile);
}

async function extractComparisonWithProfile(
  finalBytes: Uint8Array,
  finalSha256: string,
  finalByteLength: number,
  profile: ParserProfile,
): Promise<CandidateComparisonExtraction> {
  if (
    !(finalBytes instanceof Uint8Array) ||
    finalBytes.length < 1 ||
    finalBytes.length > CANDIDATE_MAX_BYTES ||
    finalBytes.length !== finalByteLength ||
    !/^[a-f0-9]{64}$/.test(finalSha256) ||
    !parserSourceSha256 ||
    activeComparisons >= MAX_CONCURRENT_COMPARISONS
  )
    throw new CandidateComparisonExtractionError();
  const input = Buffer.from(finalBytes);
  if (sha256(input) !== finalSha256) throw new CandidateComparisonExtractionError();
  ++activeComparisons;
  try {
    if (sha256(readFileSync(parserPath)) !== parserSourceSha256)
      throw new CandidateComparisonExtractionError();
    const result = await createDocumentExtractor(profile)(input, DOCX_MEDIA_TYPE);
    if (
      sha256(readFileSync(parserPath)) !== parserSourceSha256 ||
      result.extractorId !== CANDIDATE_COMPARISON_EXTRACTOR_ID ||
      result.extractorVersion !== CANDIDATE_COMPARISON_EXTRACTOR_VERSION
    )
      throw new CandidateComparisonExtractionError();
    return Object.freeze({
      ...result,
      configurationSha256,
      sourceSha256: parserSourceSha256,
    });
  } catch {
    // Raw document text, file paths and parser diagnostics never become public failures.
    throw new CandidateComparisonExtractionError();
  } finally {
    --activeComparisons;
  }
}
