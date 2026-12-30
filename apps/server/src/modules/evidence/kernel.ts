import {
  assertDocumentVersion,
  assertExtractionVersion,
  assertSourceSpan,
  type DocumentVersion,
  type ExtractionVersion,
  type SourceSpan,
} from '@open-legal-workbench/contracts';

/** A deterministic adapter; the domain has no Node crypto or provider dependency. */
export type Sha256 = (bytes: Uint8Array) => string;

export type EvidenceErrorCode =
  | 'DOCUMENT_VERSION_MISMATCH'
  | 'DOCUMENT_HASH_MISMATCH'
  | 'EXTRACTION_VERSION_MISMATCH'
  | 'EXTRACTION_HASH_MISMATCH'
  | 'INVALID_UNICODE'
  | 'INVALID_RANGE'
  | 'INVALID_UTF8_BOUNDARY'
  | 'QUOTE_MISMATCH'
  | 'QUOTE_HASH_MISMATCH'
  | 'INVALID_HASH_ADAPTER';

export class EvidenceError extends Error {
  constructor(readonly code: EvidenceErrorCode) {
    super(code);
    this.name = 'EvidenceError';
  }
}

export interface ExtractionBinding {
  readonly documentVersion: DocumentVersion;
  readonly extractionVersion: ExtractionVersion;
}

export interface EvidenceBinding extends ExtractionBinding {
  readonly span: SourceSpan;
}

export interface ResolvedEvidence extends EvidenceBinding {
  readonly documentVersion: Readonly<DocumentVersion>;
  readonly extractionVersion: Readonly<ExtractionVersion>;
  readonly span: Readonly<SourceSpan>;
  readonly quote: string;
}

const encoder = new TextEncoder();
// ignoreBOM preserves U+FEFF as content instead of stripping it at a selected span's start.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function hash(bytes: Uint8Array, sha256: Sha256): string {
  const digest = sha256(bytes);
  if (!/^[a-f0-9]{64}$/.test(digest)) throw new EvidenceError('INVALID_HASH_ADAPTER');
  return digest;
}

function encodeExact(text: string): Uint8Array {
  const bytes = encoder.encode(text);
  // TextEncoder replaces unpaired UTF-16 surrogates; never accept that silently.
  if (decoder.decode(bytes) !== text) throw new EvidenceError('INVALID_UNICODE');
  return bytes;
}

export function validateExtraction(input: ExtractionBinding, sha256: Sha256): Uint8Array {
  const { documentVersion, extractionVersion } = input;
  assertDocumentVersion(documentVersion);
  assertExtractionVersion(extractionVersion);
  if (documentVersion.id !== extractionVersion.documentVersionId) {
    throw new EvidenceError('DOCUMENT_VERSION_MISMATCH');
  }
  if (documentVersion.contentSha256 !== extractionVersion.documentContentSha256) {
    throw new EvidenceError('DOCUMENT_HASH_MISMATCH');
  }
  const bytes = encodeExact(extractionVersion.normalizedText);
  if (hash(bytes, sha256) !== extractionVersion.textSha256) {
    throw new EvidenceError('EXTRACTION_HASH_MISMATCH');
  }
  return bytes;
}

function boundary(bytes: Uint8Array, offset: number): boolean {
  if (offset === 0 || offset === bytes.length) return true;
  const byte = bytes[offset];
  return byte !== undefined && (byte & 0xc0) !== 0x80;
}

function selectQuote(bytes: Uint8Array, startByte: number, endByte: number): string {
  if (
    !Number.isSafeInteger(startByte) ||
    !Number.isSafeInteger(endByte) ||
    startByte < 0 ||
    endByte <= startByte ||
    endByte > bytes.length
  ) {
    throw new EvidenceError('INVALID_RANGE');
  }
  if (!boundary(bytes, startByte) || !boundary(bytes, endByte)) {
    throw new EvidenceError('INVALID_UTF8_BOUNDARY');
  }
  return decoder.decode(bytes.subarray(startByte, endByte));
}

/** Resolve only the supplied historical versions. There is no latest-version fallback. */
export function resolveEvidence(
  input: EvidenceBinding,
  sha256: Sha256,
): Readonly<ResolvedEvidence> {
  const bytes = validateExtraction(input, sha256);
  const { documentVersion, extractionVersion, span } = input;
  assertSourceSpan(span);
  if (span.documentVersionId !== documentVersion.id) {
    throw new EvidenceError('DOCUMENT_VERSION_MISMATCH');
  }
  if (span.documentContentSha256 !== documentVersion.contentSha256) {
    throw new EvidenceError('DOCUMENT_HASH_MISMATCH');
  }
  if (span.extractionVersionId !== extractionVersion.id) {
    throw new EvidenceError('EXTRACTION_VERSION_MISMATCH');
  }
  if (span.extractionTextSha256 !== extractionVersion.textSha256) {
    throw new EvidenceError('EXTRACTION_HASH_MISMATCH');
  }
  const quote = selectQuote(bytes, span.startByte, span.endByte);
  if (span.quote !== quote) throw new EvidenceError('QUOTE_MISMATCH');
  if (hash(encodeExact(quote), sha256) !== span.quoteSha256) {
    throw new EvidenceError('QUOTE_HASH_MISMATCH');
  }
  // All contracts are flat scalar records. Copies ensure freezing never mutates callers.
  return Object.freeze({
    documentVersion: Object.freeze({ ...documentVersion }),
    extractionVersion: Object.freeze({ ...extractionVersion }),
    span: Object.freeze({ ...span }),
    quote,
  });
}

export interface CreateSourceSpanInput extends ExtractionBinding {
  readonly id: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly createdAt: string;
}

export function createSourceSpan(
  input: CreateSourceSpanInput,
  sha256: Sha256,
): Readonly<SourceSpan> {
  const bytes = validateExtraction(input, sha256);
  const quote = selectQuote(bytes, input.startByte, input.endByte);
  const span: SourceSpan = {
    schemaVersion: 1,
    id: input.id,
    documentVersionId: input.documentVersion.id,
    documentContentSha256: input.documentVersion.contentSha256,
    extractionVersionId: input.extractionVersion.id,
    extractionTextSha256: input.extractionVersion.textSha256,
    offsetUnit: 'utf8-byte',
    startByte: input.startByte,
    endByte: input.endByte,
    quote,
    quoteSha256: hash(encodeExact(quote), sha256),
    createdAt: input.createdAt,
  };
  return resolveEvidence({ ...input, span }, sha256).span;
}
