import { createHash } from 'node:crypto';
import {
  assertDocumentVersion,
  assertExtractionVersion,
  type DocumentVersion,
  type ExtractionVersion,
} from '@open-legal-workbench/contracts';
import {
  canonicalPdfParserConfiguration,
  parsePdfParserConfigurationBytes,
  pdfPageMapDigest,
  validatePdfPageMap,
  PDF_CONFIGURATION_MAX_BYTES,
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_PROFILE_ID,
  PDF_PARSER_VERSION,
  PDF_REPRESENTATION_PROFILE,
  type ImmutablePdfPageMap,
} from '../modules/evidence/index.js';
import type { PdfExtractedPage, PdfExtractionResult } from './pdf-extractionports.js';
import { snapshotPdfOriginalBytes } from './pdf-ingestion-bytes.js';

const limits = Object.freeze({ maxPages: 128, maxTextBytes: 2 * 1024 * 1024 });
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const warningCodes = new Set([
  'ANNOTATION_CONTENT_NOT_IN_TEXT',
  'STATIC_ANNOTATION_APPEARANCE_NOT_IN_TEXT',
  'EXTERNAL_LINK_NOT_FOLLOWED',
  'PARSER_WARNING_PRESENT',
]);
export class PdfIngestionArtifactError extends Error {
  constructor() {
    super('Invalid PDF ingestion artifact binding');
    this.name = 'PdfIngestionArtifactError';
  }
}
function invalid(): never {
  throw new PdfIngestionArtifactError();
}
function record(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return invalid();
  const ownKeys = Reflect.ownKeys(value);
  if (
    ownKeys.length !== keys.length ||
    ownKeys.some((key) => typeof key !== 'string' || !keys.includes(key))
  )
    return invalid();
  const snapshot: Record<string, unknown> = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable)
      return invalid();
    snapshot[key] = descriptor.value as unknown;
  }
  return Object.freeze(snapshot);
}
function dataArray(value: unknown, maximum: number, minimum = 0): readonly unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return invalid();
  const count: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value;
  if (
    typeof count !== 'number' ||
    !Number.isSafeInteger(count) ||
    count < minimum ||
    count > maximum
  )
    return invalid();
  // Dense ordinary arrays only: no accessors, overrides, symbols or hidden callable behavior.
  if (Reflect.ownKeys(value).length !== count + 1) return invalid();
  const snapshot: unknown[] = [];
  for (let index = 0; index < count; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
    if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable)
      return invalid();
    snapshot.push(descriptor.value as unknown);
  }
  return Object.freeze(snapshot);
}
function digest(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}
function warnings(value: unknown): readonly string[] {
  const snapshot = dataArray(value, 32).map((item: unknown) => {
    if (typeof item !== 'string' || !warningCodes.has(item)) return invalid();
    return item;
  });
  if (new Set(snapshot).size !== snapshot.length) return invalid();
  return Object.freeze(snapshot);
}

/** Synchronous bounded ownership transfer. No caller-owned object/array survives this return.
 * Consistency is not proof that a parser ran or its declared physical runtime exists. */
export function snapshotPdfExtractionResult(raw: unknown): PdfExtractionResult {
  const value = record(raw, [
    'kind',
    'profileId',
    'representationProfile',
    'normalizedText',
    'textSha256',
    'inputSha256',
    'warnings',
    'pages',
    'extractorId',
    'extractorVersion',
    'configurationSha256',
    'configuration',
  ]);
  if (
    value.kind !== 'pdf' ||
    value.profileId !== PDF_PARSER_PROFILE_ID ||
    value.representationProfile !== PDF_REPRESENTATION_PROFILE ||
    value.extractorId !== PDF_PARSER_EXTRACTOR_ID ||
    value.extractorVersion !== PDF_PARSER_VERSION ||
    typeof value.normalizedText !== 'string' ||
    value.normalizedText.length > limits.maxTextBytes ||
    !value.normalizedText.isWellFormed() ||
    Buffer.byteLength(value.normalizedText, 'utf8') > limits.maxTextBytes ||
    !digest(value.textSha256) ||
    !digest(value.inputSha256) ||
    !digest(value.configurationSha256)
  )
    return invalid();
  if (hash(Buffer.from(value.normalizedText, 'utf8')) !== value.textSha256) return invalid();
  const globalWarnings = warnings(value.warnings);
  const pages = dataArray(value.pages, limits.maxPages, 1).map(
    (item): Readonly<PdfExtractedPage> => {
      const page = record(item, [
        'page',
        'startByte',
        'endByte',
        'textSha256',
        'state',
        'warnings',
      ]);
      if (
        !Number.isSafeInteger(page.page) ||
        (page.page as number) < 1 ||
        !Number.isSafeInteger(page.startByte) ||
        (page.startByte as number) < 0 ||
        !Number.isSafeInteger(page.endByte) ||
        (page.endByte as number) < 0 ||
        !digest(page.textSha256) ||
        (page.state !== 'text-present' && page.state !== 'no-extractable-text')
      )
        return invalid();
      const pageWarnings = warnings(page.warnings);
      if (pageWarnings.some((code) => !globalWarnings.includes(code))) return invalid();
      return Object.freeze({
        page: page.page as number,
        startByte: page.startByte as number,
        endByte: page.endByte as number,
        textSha256: page.textSha256,
        state: page.state,
        warnings: pageWarnings,
      });
    },
  );
  const supplied = record(value.configuration, ['configuration', 'canonicalJson', 'sha256']);
  if (
    typeof supplied.canonicalJson !== 'string' ||
    supplied.canonicalJson.length > PDF_CONFIGURATION_MAX_BYTES ||
    Buffer.byteLength(supplied.canonicalJson, 'utf8') > PDF_CONFIGURATION_MAX_BYTES ||
    supplied.sha256 !== value.configurationSha256
  )
    return invalid();
  // Parse exact canonical bytes, independently reject a contradictory duplicate object record.
  const configuration = parsePdfParserConfigurationBytes(
    Buffer.from(supplied.canonicalJson, 'utf8'),
    value.configurationSha256,
    hash,
  );
  if (
    configuration.configuration.profileId !== PDF_PARSER_PROFILE_ID ||
    canonicalPdfParserConfiguration(supplied.configuration, hash).canonicalJson !==
      configuration.canonicalJson
  )
    return invalid();
  return Object.freeze({
    kind: 'pdf',
    profileId: PDF_PARSER_PROFILE_ID,
    representationProfile: PDF_REPRESENTATION_PROFILE,
    normalizedText: value.normalizedText,
    textSha256: value.textSha256,
    inputSha256: value.inputSha256,
    extractorId: PDF_PARSER_EXTRACTOR_ID,
    extractorVersion: PDF_PARSER_VERSION,
    configurationSha256: value.configurationSha256,
    configuration,
    pages: Object.freeze(pages),
    warnings: globalWarnings,
  });
}

export interface BuildPdfIngestionArtifactsInput {
  readonly documentVersionId: string;
  readonly extractionVersionId: string;
  readonly pageMapId: string;
  readonly matterId: string;
  readonly originalBytes: Uint8Array;
  readonly originalSha256: string;
  readonly documentCreatedAt: string;
  readonly extractionCreatedAt: string;
  readonly pageMapCreatedAt: string;
  readonly result: PdfExtractionResult;
}
export interface PdfIngestionArtifacts {
  readonly documentVersion: Readonly<DocumentVersion>;
  readonly extractionVersion: Readonly<ExtractionVersion>;
  readonly pageMap: ImmutablePdfPageMap;
  readonly warnings: readonly string[];
  readonly configurationCanonicalJson: string;
  readonly configurationSha256: string;
}

/** Pure deterministic construction from actual reserved identities and retained times.
 * No authorization, lease, parser execution, persistence or admission is performed here.
 * Call synchronously before any await; output retains no mutable original buffer. */
export function buildPdfIngestionArtifacts(
  raw: BuildPdfIngestionArtifactsInput,
): PdfIngestionArtifacts {
  const input = record(raw, [
    'documentVersionId',
    'extractionVersionId',
    'pageMapId',
    'matterId',
    'originalBytes',
    'originalSha256',
    'documentCreatedAt',
    'extractionCreatedAt',
    'pageMapCreatedAt',
    'result',
  ]);
  if (
    typeof input.documentVersionId !== 'string' ||
    typeof input.extractionVersionId !== 'string' ||
    typeof input.pageMapId !== 'string' ||
    typeof input.matterId !== 'string' ||
    typeof input.documentCreatedAt !== 'string' ||
    typeof input.extractionCreatedAt !== 'string' ||
    typeof input.pageMapCreatedAt !== 'string' ||
    !digest(input.originalSha256) ||
    !(input.originalBytes instanceof Uint8Array)
  )
    return invalid();
  let original: Uint8Array;
  try {
    original = snapshotPdfOriginalBytes(input.originalBytes);
  } catch {
    return invalid();
  }
  const result = snapshotPdfExtractionResult(input.result);
  const originalSha256 = hash(original);
  if (input.originalSha256 !== originalSha256 || result.inputSha256 !== originalSha256)
    return invalid();
  const documentVersion = Object.freeze({
    schemaVersion: 1 as const,
    id: input.documentVersionId,
    matterId: input.matterId,
    contentSha256: originalSha256,
    mediaType: 'application/pdf',
    byteLength: original.length,
    createdAt: input.documentCreatedAt,
  });
  const extractionVersion = Object.freeze({
    schemaVersion: 1 as const,
    id: input.extractionVersionId,
    documentVersionId: documentVersion.id,
    documentContentSha256: originalSha256,
    normalizedText: result.normalizedText,
    textSha256: result.textSha256,
    textEncoding: 'utf-8' as const,
    extractorId: result.extractorId,
    extractorVersion: result.extractorVersion,
    configurationSha256: result.configurationSha256,
    createdAt: input.extractionCreatedAt,
  });
  assertDocumentVersion(documentVersion);
  assertExtractionVersion(extractionVersion);
  const body = {
    schemaVersion: 1 as const,
    id: input.pageMapId,
    documentVersionId: documentVersion.id,
    documentContentSha256: originalSha256,
    extractionVersionId: extractionVersion.id,
    extractionTextSha256: extractionVersion.textSha256,
    extractorId: extractionVersion.extractorId,
    extractorVersion: extractionVersion.extractorVersion,
    configurationSha256: extractionVersion.configurationSha256,
    representationProfile: result.representationProfile,
    offsetUnit: 'utf8-byte' as const,
    pageCount: result.pages.length,
    pages: result.pages,
    createdAt: input.pageMapCreatedAt,
  };
  const pageMap = validatePdfPageMap(
    {
      documentVersion,
      extractionVersion,
      // Contract types describe mutable JSON; this fresh array is immediately validated/frozen.
      pageMap: {
        ...body,
        pages: body.pages.map((page) => ({ ...page, warnings: [...page.warnings] })),
        sha256: pdfPageMapDigest(body, hash),
      },
      limits,
    },
    hash,
  );
  return Object.freeze({
    documentVersion,
    extractionVersion,
    pageMap,
    warnings: result.warnings,
    configurationCanonicalJson: result.configuration.canonicalJson,
    configurationSha256: result.configurationSha256,
  });
}
