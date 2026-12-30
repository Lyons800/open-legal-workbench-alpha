import { createHash } from 'node:crypto';
import type { ExtractedDocument, IngestionErrorCode } from './workerports.js';
import { classifyLegacyIngestionFailure, type IngestionWorkerHooks } from './ingestion-worker.js';
import type { PdfExtractionPort, PdfExtractionResult } from './pdf-extractionports.js';
import { snapshotPdfExtractionResult } from './pdf-ingestion-artifacts.js';
import { snapshotPdfOriginalBytes } from './pdf-ingestion-bytes.js';

export const LEGACY_INTAKE_PROFILE = 'docx-txt-intake-v1';
export const PDF_INTAKE_PROFILE = 'native-pdf-intake-v1';
export const PDF_INGESTION_ERROR_CODES = Object.freeze([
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
] as const);
export type PdfIngestionErrorCode = (typeof PDF_INGESTION_ERROR_CODES)[number];
export type IntakeProfile = typeof LEGACY_INTAKE_PROFILE | typeof PDF_INTAKE_PROFILE;
export interface IntakeFailureIntent {
  readonly intakeProfile: IntakeProfile;
  readonly errorCode: IngestionErrorCode;
  readonly pdfErrorCode: PdfIngestionErrorCode | null;
  readonly runtimeAction: 'none' | 'unavailable' | 'quarantine';
}
export interface IntakeFailureVerdict {
  readonly code: Readonly<IntakeFailureIntent>;
  readonly retryable: boolean;
}
/** Configuration is pinned for this instance. Availability follows an actual probe and may only
 * withdraw; restart/reprobe creates a new owner. Metadata consistency alone is not capability. */
export interface PdfIntakeRuntime {
  readonly configurationSha256: string;
  readonly isAvailable: () => boolean;
  readonly withdraw: () => void;
  readonly quarantine: () => void;
  readonly extract: PdfExtractionPort;
}

const runtimeOwner = Symbol('owned-pdf-intake-runtime');
export interface OwnedPdfIntakeRuntime extends PdfIntakeRuntime {
  readonly [runtimeOwner]: true;
}
/** Own availability for this worker/store lifetime. An adapter notification cannot restore it.
 * Creating this owner does not perform the mandatory physical runtime probe. */
export function ownPdfIntakeRuntime(input: PdfIntakeRuntime): OwnedPdfIntakeRuntime {
  const { configurationSha256, isAvailable, extract, withdraw, quarantine } = input;
  if (
    typeof configurationSha256 !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(configurationSha256) ||
    typeof isAvailable !== 'function' ||
    typeof extract !== 'function' ||
    typeof withdraw !== 'function' ||
    typeof quarantine !== 'function'
  )
    return invalid();
  let blocked = false;
  const withdrawOwner = () => {
    blocked = true;
    try {
      withdraw();
    } catch {
      /* The local owner stays withdrawn even if notification fails. */
    }
  };
  const available = () => {
    if (blocked) return false;
    try {
      if (isAvailable() === true) return true;
    } catch {
      /* An uncertain availability observation grants no capability. */
    }
    withdrawOwner();
    return false;
  };
  return Object.freeze({
    [runtimeOwner]: true as const,
    configurationSha256,
    isAvailable: available,
    extract: (bytes: Uint8Array) => {
      if (!available())
        return Promise.reject(
          Object.assign(new Error('PDF runtime withdrawn'), { code: 'PDF_RUNTIME_UNAVAILABLE' }),
        );
      return extract(bytes);
    },
    withdraw: withdrawOwner,
    quarantine: () => {
      blocked = true;
      try {
        quarantine();
      } catch {
        /* Quarantine stays authoritative. */
      }
    },
  });
}

export type ProfiledIngestionResult =
  | Readonly<{
      intakeProfile: typeof LEGACY_INTAKE_PROFILE;
      extraction: Readonly<ExtractedDocument>;
    }>
  | Readonly<{ intakeProfile: typeof PDF_INTAKE_PROFILE; extraction: PdfExtractionResult }>;
function invalid(): never {
  throw new TypeError('Invalid owned ingestion metadata');
}
function record(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return invalid();
  const own = Reflect.ownKeys(value);
  if (
    own.length !== keys.length ||
    own.some((key) => typeof key !== 'string' || !keys.includes(key))
  )
    return invalid();
  const copy: Record<string, unknown> = {};
  for (const key of keys) {
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (!d || !Object.hasOwn(d, 'value') || !d.enumerable) return invalid();
    copy[key] = d.value as unknown;
  }
  return Object.freeze(copy);
}
function dense(value: unknown, maximum: number): readonly unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return invalid();
  const count: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value;
  if (
    typeof count !== 'number' ||
    !Number.isSafeInteger(count) ||
    count < 0 ||
    count > maximum ||
    Reflect.ownKeys(value).length !== count + 1
  )
    return invalid();
  const copy: unknown[] = [];
  for (let i = 0; i < count; i++) {
    const d = Object.getOwnPropertyDescriptor(value, String(i));
    if (!d || !Object.hasOwn(d, 'value') || !d.enumerable) return invalid();
    copy.push(d.value as unknown);
  }
  return Object.freeze(copy);
}
export function snapshotLegacyExtraction(raw: unknown): Readonly<ExtractedDocument> {
  const v = record(raw, ['normalizedText', 'warnings', 'extractorId', 'extractorVersion']);
  if (
    typeof v.normalizedText !== 'string' ||
    !v.normalizedText.isWellFormed() ||
    v.normalizedText.length > 2097152 ||
    Buffer.byteLength(v.normalizedText, 'utf8') > 2097152 ||
    typeof v.extractorId !== 'string' ||
    !v.extractorId ||
    v.extractorId.length > 256 ||
    typeof v.extractorVersion !== 'string' ||
    !v.extractorVersion ||
    v.extractorVersion.length > 256
  )
    return invalid();
  const warnings = dense(v.warnings, 32).map((w) => {
    if (typeof w !== 'string' || !w.isWellFormed() || w.length > 512) return invalid();
    return w;
  });
  return Object.freeze({
    normalizedText: v.normalizedText,
    warnings: Object.freeze(warnings),
    extractorId: v.extractorId,
    extractorVersion: v.extractorVersion,
  });
}
function errorCode(error: unknown): unknown {
  if (!error || typeof error !== 'object') return undefined;
  const d = Object.getOwnPropertyDescriptor(error, 'code');
  return d && Object.hasOwn(d, 'value') ? (d.value as unknown) : undefined;
}
export function pdfFailureForCode(code: PdfIngestionErrorCode): IntakeFailureVerdict {
  if (!PDF_INGESTION_ERROR_CODES.includes(code)) return invalid();
  const timeout = code === 'PDF_TIMEOUT';
  const transient = [
    'PDF_RESOURCE_LIMIT',
    'PDF_PARSER_UNAVAILABLE',
    'PDF_RUNTIME_UNAVAILABLE',
  ].includes(code);
  const unavailable =
    transient ||
    ['PDF_OUTPUT_LIMIT', 'PDF_CLEANUP_UNCONFIRMED', 'PDF_INVALID_RESPONSE'].includes(code);
  return Object.freeze({
    code: Object.freeze({
      intakeProfile: PDF_INTAKE_PROFILE,
      errorCode: timeout
        ? 'EXTRACTION_TIMEOUT'
        : unavailable
          ? 'EXTRACTION_UNAVAILABLE'
          : 'INVALID_DOCUMENT',
      pdfErrorCode: code,
      runtimeAction:
        code === 'PDF_CLEANUP_UNCONFIRMED'
          ? 'quarantine'
          : ['PDF_PARSER_UNAVAILABLE', 'PDF_RUNTIME_UNAVAILABLE'].includes(code)
            ? 'unavailable'
            : 'none',
    }),
    retryable: timeout || transient,
  });
}
export function classifyPdfIngestionFailure(error: unknown): IntakeFailureVerdict {
  const code = errorCode(error);
  return pdfFailureForCode(
    typeof code === 'string' && PDF_INGESTION_ERROR_CODES.some((c) => c === code)
      ? (code as PdfIngestionErrorCode)
      : 'PDF_INVALID_RESPONSE',
  );
}
class OwnedIntakeFailure extends Error {
  constructor(readonly verdict: IntakeFailureVerdict) {
    super('Owned ingestion failure');
    Object.freeze(this);
  }
}
function legacyFailure(error: unknown): IntakeFailureVerdict {
  const verdict = classifyLegacyIngestionFailure(error);
  return Object.freeze({
    code: Object.freeze({
      intakeProfile: LEGACY_INTAKE_PROFILE,
      errorCode: verdict.code,
      pdfErrorCode: null,
      runtimeAction: 'none',
    }),
    retryable: verdict.retryable,
  });
}
export function snapshotIntakeFailure(
  raw: unknown,
  retryable: boolean,
): Readonly<IntakeFailureIntent> {
  const v = record(raw, ['intakeProfile', 'errorCode', 'pdfErrorCode', 'runtimeAction']);
  if (typeof retryable !== 'boolean') return invalid();
  if (v.intakeProfile === PDF_INTAKE_PROFILE) {
    if (
      typeof v.pdfErrorCode !== 'string' ||
      !PDF_INGESTION_ERROR_CODES.some((c) => c === v.pdfErrorCode)
    )
      return invalid();
    const expected = pdfFailureForCode(v.pdfErrorCode as PdfIngestionErrorCode);
    if (
      v.errorCode !== expected.code.errorCode ||
      v.runtimeAction !== expected.code.runtimeAction ||
      retryable !== expected.retryable
    )
      return invalid();
    return expected.code;
  }
  if (
    v.intakeProfile !== LEGACY_INTAKE_PROFILE ||
    v.pdfErrorCode !== null ||
    v.runtimeAction !== 'none' ||
    ![
      'INVALID_DOCUMENT',
      'EXTRACTION_UNAVAILABLE',
      'EXTRACTION_TIMEOUT',
      'ATTEMPTS_EXHAUSTED',
      'ACCESS_REVOKED',
      'INTERNAL_ERROR',
    ].includes(v.errorCode as string)
  )
    return invalid();
  return Object.freeze({
    intakeProfile: LEGACY_INTAKE_PROFILE,
    errorCode: v.errorCode as IngestionErrorCode,
    pdfErrorCode: null,
    runtimeAction: 'none',
  });
}
export function snapshotProfiledIngestionResult(raw: unknown): ProfiledIngestionResult {
  const v = record(raw, ['intakeProfile', 'extraction']);
  if (v.intakeProfile === PDF_INTAKE_PROFILE) {
    try {
      return Object.freeze({
        intakeProfile: PDF_INTAKE_PROFILE,
        extraction: snapshotPdfExtractionResult(v.extraction),
      });
    } catch (error) {
      throw new OwnedIntakeFailure(classifyPdfIngestionFailure(error));
    }
  }
  if (v.intakeProfile === LEGACY_INTAKE_PROFILE) {
    try {
      return Object.freeze({
        intakeProfile: LEGACY_INTAKE_PROFILE,
        extraction: snapshotLegacyExtraction(v.extraction),
      });
    } catch {
      throw new OwnedIntakeFailure(legacyFailure({ code: 'INVALID_PARSER_RESPONSE' }));
    }
  }
  return invalid();
}
export function createProfiledIngestionPolicy(options: {
  readonly legacyExtract: (bytes: Uint8Array, mediaType: string) => Promise<ExtractedDocument>;
  readonly pdfRuntime?: PdfIntakeRuntime;
}) {
  const legacyExtract = options.legacyExtract,
    runtime = options.pdfRuntime ? ownPdfIntakeRuntime(options.pdfRuntime) : undefined;
  const config = runtime?.configurationSha256;
  if (runtime && (typeof config !== 'string' || !/^[a-f0-9]{64}$/u.test(config))) return invalid();
  const available = runtime?.isAvailable,
    extractPdf = runtime?.extract,
    withdraw = runtime?.withdraw,
    quarantine = runtime?.quarantine;
  const hooks: IngestionWorkerHooks<
    ProfiledIngestionResult,
    Readonly<IntakeFailureIntent>
  > = Object.freeze({
    snapshotResult: snapshotProfiledIngestionResult,
    classifyFailure: (error: unknown) =>
      error instanceof OwnedIntakeFailure ? error.verdict : legacyFailure(error),
  });
  return Object.freeze({
    hooks,
    runtime,
    extract: async (bytes: Uint8Array, mediaType: string): Promise<ProfiledIngestionResult> => {
      if (mediaType === 'application/pdf') {
        try {
          if (!available?.() || !extractPdf)
            throw Object.assign(new Error('PDF runtime unavailable'), {
              code: 'PDF_RUNTIME_UNAVAILABLE',
            });
          const original = snapshotPdfOriginalBytes(bytes);
          const inputSha = createHash('sha256').update(original).digest('hex');
          const result = snapshotPdfExtractionResult(await extractPdf(original));
          if (result.configurationSha256 !== config || result.inputSha256 !== inputSha)
            throw Object.assign(new Error('Invalid PDF response binding'), {
              code: 'PDF_INVALID_RESPONSE',
            });
          return Object.freeze({ intakeProfile: PDF_INTAKE_PROFILE, extraction: result });
        } catch (error) {
          const verdict = classifyPdfIngestionFailure(error);
          // Operational withdrawal happens before the generic loop can await heartbeat or lose its lease.
          if (verdict.code.runtimeAction === 'quarantine') quarantine?.();
          else if (verdict.code.runtimeAction === 'unavailable') withdraw?.();
          throw new OwnedIntakeFailure(verdict);
        }
      }
      try {
        if (
          ![
            'text/plain',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          ].includes(mediaType)
        )
          throw Object.assign(new Error('Unsupported ingestion media type'), {
            code: 'UNSUPPORTED_MEDIA_TYPE',
          });
        return Object.freeze({
          intakeProfile: LEGACY_INTAKE_PROFILE,
          extraction: snapshotLegacyExtraction(await legacyExtract(bytes, mediaType)),
        });
      } catch (error) {
        throw new OwnedIntakeFailure(legacyFailure(error));
      }
    },
  });
}
