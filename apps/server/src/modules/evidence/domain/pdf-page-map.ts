import { assertContract, type PdfPageMap } from '@open-legal-workbench/contracts';
import {
  EvidenceError,
  resolveEvidence,
  validateExtraction,
  type EvidenceBinding,
  type ExtractionBinding,
  type Sha256,
} from '../kernel.js';

export type PdfPageMapErrorCode =
  | 'INVALID_PAGE_MAP_LIMITS'
  | 'PAGE_MAP_LIMIT_EXCEEDED'
  | 'PAGE_MAP_IDENTITY_MISMATCH'
  | 'PAGE_MAP_RANGE_MISMATCH'
  | 'PAGE_MAP_TEXT_MISMATCH'
  | 'PAGE_MAP_HASH_MISMATCH'
  | 'PAGE_MAP_UNSUPPORTED_CONTROL'
  | 'PAGE_MAP_NO_QUOTED_TEXT';

export class PdfPageMapError extends Error {
  constructor(readonly code: PdfPageMapErrorCode) {
    super(code);
    this.name = 'PdfPageMapError';
  }
}

/** Caller-owned operation bounds, not an adopted parser or admission profile. */
export interface PdfPageMapLimits {
  readonly maxPages: number;
  readonly maxTextBytes: number;
}
export interface PdfPageMapBinding extends ExtractionBinding {
  readonly pageMap: PdfPageMap;
  readonly limits: PdfPageMapLimits;
}
type Page = PdfPageMap['pages'][number];
export type ImmutablePdfPageMap = Omit<Readonly<PdfPageMap>, 'pages'> & {
  readonly pages: readonly (Omit<Readonly<Page>, 'warnings'> & {
    readonly warnings: readonly string[];
  })[];
};

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function digest(bytes: Uint8Array, sha256: Sha256): string {
  const value = sha256(bytes);
  if (!/^[a-f0-9]{64}$/.test(value)) throw new EvidenceError('INVALID_HASH_ADAPTER');
  return value;
}

/** Fixed canonical body bytes for digesting and immutable persistence; not validation or a signature. */
export function pdfPageMapBodyBytes(map: Omit<ImmutablePdfPageMap, 'sha256'>): Uint8Array {
  return encoder.encode(
    JSON.stringify({
      schemaVersion: map.schemaVersion,
      id: map.id,
      documentVersionId: map.documentVersionId,
      documentContentSha256: map.documentContentSha256,
      extractionVersionId: map.extractionVersionId,
      extractionTextSha256: map.extractionTextSha256,
      extractorId: map.extractorId,
      extractorVersion: map.extractorVersion,
      configurationSha256: map.configurationSha256,
      representationProfile: map.representationProfile,
      offsetUnit: map.offsetUnit,
      pageCount: map.pageCount,
      pages: map.pages.map((page) => ({
        page: page.page,
        startByte: page.startByte,
        endByte: page.endByte,
        textSha256: page.textSha256,
        state: page.state,
        warnings: [...page.warnings],
      })),
      createdAt: map.createdAt,
    }),
  );
}

/** All fields except the digest itself participate; preserve historical digest identity. */
export function pdfPageMapDigest(map: Omit<ImmutablePdfPageMap, 'sha256'>, sha256: Sha256): string {
  return digest(pdfPageMapBodyBytes(map), sha256);
}

/** Consistency against supplied immutable versions; no original-byte, fidelity or access proof. */
export function validatePdfPageMap(input: PdfPageMapBinding, sha256: Sha256): ImmutablePdfPageMap {
  const { pageMap: map, documentVersion: document, extractionVersion: extraction, limits } = input;
  if (
    !Number.isSafeInteger(limits.maxPages) ||
    limits.maxPages < 1 ||
    !Number.isSafeInteger(limits.maxTextBytes) ||
    limits.maxTextBytes < 0
  )
    throw new PdfPageMapError('INVALID_PAGE_MAP_LIMITS');
  // Check coarse sizes before structural validation, encoding or hashing.
  if (
    (Array.isArray(map?.pages) && map.pages.length > limits.maxPages) ||
    (typeof extraction?.normalizedText === 'string' &&
      extraction.normalizedText.length > limits.maxTextBytes)
  )
    throw new PdfPageMapError('PAGE_MAP_LIMIT_EXCEEDED');
  assertContract('pdf-page-map', map);
  const bytes = validateExtraction(input, sha256);
  if (bytes.length > limits.maxTextBytes) throw new PdfPageMapError('PAGE_MAP_LIMIT_EXCEEDED');
  if (
    document.mediaType !== 'application/pdf' ||
    map.documentVersionId !== document.id ||
    map.documentContentSha256 !== document.contentSha256 ||
    map.extractionVersionId !== extraction.id ||
    map.extractionTextSha256 !== extraction.textSha256 ||
    map.extractorId !== extraction.extractorId ||
    map.extractorVersion !== extraction.extractorVersion ||
    map.configurationSha256 !== extraction.configurationSha256
  )
    throw new PdfPageMapError('PAGE_MAP_IDENTITY_MISMATCH');
  // Preserve TAB/LF/CR/form-feed exactly; never silently remove other C0/C1 controls.
  if (/[\u0000-\u0008\u000B\u000E-\u001F\u007F-\u009F]/u.test(extraction.normalizedText)) {
    throw new PdfPageMapError('PAGE_MAP_UNSUPPORTED_CONTROL');
  }
  if (map.pageCount !== map.pages.length) throw new PdfPageMapError('PAGE_MAP_RANGE_MISMATCH');
  let expectedStart = 0;
  for (const [index, page] of map.pages.entries()) {
    if (
      page.page !== index + 1 ||
      page.startByte !== expectedStart ||
      page.endByte < page.startByte ||
      page.endByte > bytes.length ||
      (index === map.pages.length - 1 && page.endByte !== bytes.length) ||
      (page.endByte !== bytes.length && (bytes[page.endByte]! & 0xc0) === 0x80)
    )
      throw new PdfPageMapError('PAGE_MAP_RANGE_MISMATCH');
    const text = bytes.subarray(page.startByte, page.endByte);
    const state = decoder.decode(text).trim().length ? 'text-present' : 'no-extractable-text';
    if (digest(text, sha256) !== page.textSha256 || page.state !== state) {
      throw new PdfPageMapError('PAGE_MAP_TEXT_MISMATCH');
    }
    if (index < map.pages.length - 1) {
      if (bytes[page.endByte] !== 0x0a) throw new PdfPageMapError('PAGE_MAP_RANGE_MISMATCH');
      expectedStart = page.endByte + 1;
    }
  }
  if (pdfPageMapDigest(map, sha256) !== map.sha256) {
    throw new PdfPageMapError('PAGE_MAP_HASH_MISMATCH');
  }
  return Object.freeze({
    ...map,
    pages: Object.freeze(
      map.pages.map((page) =>
        Object.freeze({
          ...page,
          warnings: Object.freeze([...page.warnings]),
        }),
      ),
    ),
  });
}

export interface PdfPageProjection {
  readonly pageMapId: string;
  readonly pageMapSha256: string;
  readonly spanId: string;
  /** Pages with quoted canonical bytes; empty intervening pages have no intersection. */
  readonly pages: readonly number[];
}

/** Resolve the exact quotation first, then project ranges; repeated text is never searched. */
export function projectPdfSourceSpan(
  input: PdfPageMapBinding & EvidenceBinding,
  sha256: Sha256,
): Readonly<PdfPageProjection> {
  const map = validatePdfPageMap(input, sha256);
  const { span } = resolveEvidence(input, sha256);
  const pages = map.pages
    .filter(
      (page) =>
        page.startByte < span.endByte &&
        page.endByte > span.startByte &&
        page.endByte > page.startByte,
    )
    .map((page) => page.page);
  if (!pages.length || !span.quote.trim().length) {
    throw new PdfPageMapError('PAGE_MAP_NO_QUOTED_TEXT');
  }
  return Object.freeze({
    pageMapId: map.id,
    pageMapSha256: map.sha256,
    spanId: span.id,
    pages: Object.freeze(pages),
  });
}
