import { createHash } from 'node:crypto';
import {
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_VERSION,
  PDF_PARSER_PROFILE_ID,
  PDF_REPRESENTATION_PROFILE,
  type PdfParserConfigurationRecord,
} from '../../modules/evidence/index.js';
import { pdfParserInvocation } from './pdf-parser-sandbox.js';
import { runPdfProcess, PdfProcessError } from './pdf-process.js';
import { PdfRuntimeUnavailableError, type VerifiedPdfRuntime } from './pdf-runtime.js';

export const PDF_MEDIA_TYPE = 'application/pdf';
export const MAX_PDF_BYTES = 5 * 1024 * 1024;
const codes = [
  'PDF_INVALID_INPUT',
  'PDF_INPUT_TOO_LARGE',
  'PDF_INVALID_DOCUMENT',
  'PDF_PAGE_LIMIT',
  'PDF_TEXT_LIMIT',
  'PDF_ENCRYPTED',
  'PDF_UNSUPPORTED_FORM_OR_XFA',
  'PDF_UNAPPLIED_REDACTION',
  'PDF_JAVASCRIPT_NOT_SUPPORTED',
  'PDF_UNSUPPORTED_STRUCTURE',
  'PDF_OPTIONAL_FEATURE_UNAVAILABLE',
  'PDF_UNSUPPORTED_UNICODE',
  'PDF_UNSUPPORTED_CONTROL',
  'PDF_RESOURCE_LIMIT',
  'PDF_PARSER_UNAVAILABLE',
  'PDF_RUNTIME_UNAVAILABLE',
  'PDF_TIMEOUT',
  'PDF_OUTPUT_LIMIT',
  'PDF_CLEANUP_UNCONFIRMED',
  'PDF_INVALID_RESPONSE',
] as const;
export type PdfExtractionErrorCode = (typeof codes)[number];
export class PdfExtractionError extends Error {
  constructor(readonly code: PdfExtractionErrorCode) {
    super(code);
    this.name = 'PdfExtractionError';
  }
}
export interface PdfExtractedPage {
  readonly page: number;
  readonly startByte: number;
  readonly endByte: number;
  readonly textSha256: string;
  readonly state: 'text-present' | 'no-extractable-text';
  readonly warnings: readonly string[];
}
export interface PdfExtractionResult {
  readonly kind: 'pdf';
  readonly profileId: typeof PDF_PARSER_PROFILE_ID;
  readonly representationProfile: typeof PDF_REPRESENTATION_PROFILE;
  readonly normalizedText: string;
  readonly textSha256: string;
  readonly inputSha256: string;
  readonly warnings: readonly string[];
  readonly pages: readonly Readonly<PdfExtractedPage>[];
  readonly extractorId: typeof PDF_PARSER_EXTRACTOR_ID;
  readonly extractorVersion: typeof PDF_PARSER_VERSION;
  readonly configurationSha256: string;
  readonly configuration: PdfParserConfigurationRecord;
}
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const typedArrayByteLengthDescriptor = Object.getOwnPropertyDescriptor(
  Object.getPrototypeOf(Uint8Array.prototype) as object,
  'byteLength',
)!;

const warningCodes = new Set([
  'ANNOTATION_CONTENT_NOT_IN_TEXT',
  'STATIC_ANNOTATION_APPEARANCE_NOT_IN_TEXT',
  'EXTERNAL_LINK_NOT_FOLLOWED',
  'PARSER_WARNING_PRESENT',
]);
function invalid(): never {
  throw new PdfExtractionError('PDF_INVALID_RESPONSE');
}
function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).sort().join(',') !== [...keys].sort().join(',')
  )
    invalid();
  return value as Record<string, unknown>;
}
function warnings(value: unknown): readonly string[] {
  if (
    !Array.isArray(value) ||
    value.length > 32 ||
    value.some((item) => typeof item !== 'string' || !warningCodes.has(item)) ||
    new Set(value).size !== value.length
  )
    invalid();
  return Object.freeze([...(value as string[])]);
}
export function parsePdfExtractionResponse(
  bytes: Uint8Array,
  input: Uint8Array,
  runtime: VerifiedPdfRuntime,
): PdfExtractionResult {
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return invalid();
  }
  if (
    raw &&
    typeof raw === 'object' &&
    !Array.isArray(raw) &&
    Object.keys(raw).join(',') === 'error'
  ) {
    const value = (raw as { error: unknown }).error;
    if (typeof value === 'string' && codes.some((code) => code === value))
      throw new PdfExtractionError(value as PdfExtractionErrorCode);
    return invalid();
  }
  const value = record(raw, [
    'kind',
    'profileId',
    'representationProfile',
    'extractorId',
    'extractorVersion',
    'configurationSha256',
    'inputSha256',
    'normalizedText',
    'textSha256',
    'pages',
    'warnings',
  ]);
  if (
    value.kind !== 'pdf' ||
    value.profileId !== PDF_PARSER_PROFILE_ID ||
    value.representationProfile !== PDF_REPRESENTATION_PROFILE ||
    value.extractorId !== PDF_PARSER_EXTRACTOR_ID ||
    value.extractorVersion !== PDF_PARSER_VERSION ||
    value.configurationSha256 !== runtime.configuration.sha256 ||
    value.inputSha256 !== hash(input) ||
    typeof value.normalizedText !== 'string' ||
    !value.normalizedText.isWellFormed() ||
    /[\u0000-\u0008\u000B\u000E-\u001F\u007F-\u009F]/u.test(value.normalizedText) ||
    !Array.isArray(value.pages) ||
    value.pages.length < 1 ||
    value.pages.length > 128
  )
    invalid();
  const text = Buffer.from(value.normalizedText, 'utf8');
  if (text.length > 2 * 1024 * 1024 || value.textSha256 !== hash(text)) invalid();
  const globalWarnings = warnings(value.warnings);
  const pages: Readonly<PdfExtractedPage>[] = [];
  let start = 0;
  for (const [index, item] of value.pages.entries()) {
    const page = record(item, ['page', 'startByte', 'endByte', 'textSha256', 'state', 'warnings']);
    if (
      page.page !== index + 1 ||
      page.startByte !== start ||
      !Number.isSafeInteger(page.endByte) ||
      (page.endByte as number) < start ||
      (page.endByte as number) > text.length
    )
      invalid();
    const end = page.endByte as number,
      bytes = text.subarray(start, end);
    let pageText: string;
    try {
      pageText = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      return invalid();
    }
    const state = pageText.trim() ? 'text-present' : 'no-extractable-text';
    if (page.textSha256 !== hash(bytes) || page.state !== state) invalid();
    const pageWarnings = warnings(page.warnings);
    if (pageWarnings.some((code) => !globalWarnings.includes(code))) invalid();
    pages.push(
      Object.freeze({
        page: index + 1,
        startByte: start,
        endByte: end,
        textSha256: hash(bytes),
        state,
        warnings: pageWarnings,
      }),
    );
    if (index + 1 < value.pages.length) {
      if (text[end] !== 0x0a) invalid();
      start = end + 1;
    } else if (end !== text.length) invalid();
  }
  return Object.freeze({
    kind: 'pdf',
    profileId: PDF_PARSER_PROFILE_ID,
    representationProfile: PDF_REPRESENTATION_PROFILE,
    extractorId: PDF_PARSER_EXTRACTOR_ID,
    extractorVersion: PDF_PARSER_VERSION,
    normalizedText: value.normalizedText,
    textSha256: hash(text),
    inputSha256: hash(input),
    configurationSha256: runtime.configuration.sha256,
    configuration: runtime.configuration,
    pages: Object.freeze(pages),
    warnings: globalWarnings,
  });
}
/** PDF-only adapter. Snapshot bytes before any await; no IDs, timestamps, admission or persistence. */
export function createPdfDocumentExtractor(runtime: VerifiedPdfRuntime) {
  return async (bytes: Uint8Array): Promise<PdfExtractionResult> => {
    if (!(bytes instanceof Uint8Array)) throw new PdfExtractionError('PDF_INVALID_INPUT');
    let byteLength: unknown;
    try {
      byteLength = typedArrayByteLengthDescriptor.get!.call(bytes);
    } catch {
      throw new PdfExtractionError('PDF_INVALID_INPUT');
    }
    if (typeof byteLength !== 'number' || !Number.isSafeInteger(byteLength) || byteLength < 1)
      throw new PdfExtractionError('PDF_INVALID_INPUT');
    if (byteLength > MAX_PDF_BYTES) throw new PdfExtractionError('PDF_INPUT_TOO_LARGE');
    // Native TypedArray construction copies its intrinsic view, ignoring caller properties.
    const input = Buffer.from(new Uint8Array(bytes));
    try {
      const invocation = await pdfParserInvocation(runtime);
      const result = await runPdfProcess(invocation, input);
      if (result.code !== 0) throw new PdfExtractionError('PDF_PARSER_UNAVAILABLE');
      if (result.errors.length) throw new PdfExtractionError('PDF_INVALID_RESPONSE');
      return parsePdfExtractionResponse(result.output, input, runtime);
    } catch (error) {
      if (error instanceof PdfExtractionError) throw error;
      if (error instanceof PdfProcessError) throw new PdfExtractionError(error.code);
      if (error instanceof PdfRuntimeUnavailableError)
        throw new PdfExtractionError('PDF_RUNTIME_UNAVAILABLE');
      throw new PdfExtractionError('PDF_PARSER_UNAVAILABLE');
    }
  };
}
