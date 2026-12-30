import type { ExtractedDocument, IngestionErrorCode, IngestionWorkerStore } from './workerports.js';

interface WorkerOptions<Result extends object, Failure> {
  readonly store: IngestionWorkerStore<Result, Failure>;
  readonly extract: (bytes: Uint8Array, mediaType: string) => Promise<Result>;
  readonly workerId: string;
  readonly leaseMs?: number;
  readonly heartbeatMs?: number;
}
export interface IngestionWorkerHooks<Result extends object, Failure> {
  /** Must synchronously capture caller-owned metadata before the heartbeat/commit await. */
  readonly snapshotResult: (result: Result) => Result;
  /** Own an immutable closed code/intent; never retain raw exception text or mutable caller data. */
  readonly classifyFailure: (error: unknown) => {
    readonly code: Failure;
    readonly retryable: boolean;
  };
}
interface OwnedWorkerOptions<Result extends object, Failure> extends WorkerOptions<
  Result,
  Failure
> {
  readonly hooks: IngestionWorkerHooks<Result, Failure>;
}
interface LegacyWorkerOptions extends WorkerOptions<ExtractedDocument, IngestionErrorCode> {
  readonly hooks?: never;
}
type DefaultLegacyOptions<Result, Failure> = [Result, Failure] extends [
  ExtractedDocument,
  IngestionErrorCode,
]
  ? [ExtractedDocument, IngestionErrorCode] extends [Result, Failure]
    ? LegacyWorkerOptions
    : never
  : never;
/** Existing callers keep their legacy policy. Nondefault specializations require both typed hooks. */
export type IngestionWorkerOptions<
  Result extends object = ExtractedDocument,
  Failure = IngestionErrorCode,
> = DefaultLegacyOptions<Result, Failure> | OwnedWorkerOptions<Result, Failure>;

export function classifyLegacyIngestionFailure(error: unknown): {
  code: IngestionErrorCode;
  retryable: boolean;
} {
  const descriptor =
    error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined;
  const code: unknown =
    descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
  if (typeof code !== 'string') return { code: 'INTERNAL_ERROR', retryable: false };
  if (code === 'EXTRACTION_TIMEOUT') return { code: 'EXTRACTION_TIMEOUT', retryable: true };
  if (['PARSER_UNAVAILABLE', 'RESOURCE_LIMIT', 'RESOURCE_LIMIT_UNAVAILABLE'].includes(code))
    return { code: 'EXTRACTION_UNAVAILABLE', retryable: true };
  if (
    [
      'UNSUPPORTED_PLATFORM',
      'PARSER_SANDBOX_UNAVAILABLE',
      'INVALID_PARSER_RESPONSE',
      'EXTRACTION_OUTPUT_LIMIT',
    ].includes(code)
  )
    return { code: 'EXTRACTION_UNAVAILABLE', retryable: false };
  // Recognized deterministic document refusals are never automatically retried.
  if (
    [
      'UNSUPPORTED_MEDIA_TYPE',
      'EMPTY_INPUT',
      'INPUT_TOO_LARGE',
      'INVALID_UTF8',
      'INVALID_TEXT',
      'INVALID_DOCX',
      'XML_TOO_LARGE',
      'XML_COMPLEXITY_LIMIT',
      'INVALID_XML',
      'UNSAFE_XML',
      'ARCHIVE_LIMIT',
      'UNSAFE_ARCHIVE_PATH',
      'DUPLICATE_ARCHIVE_ENTRY',
      'UNSAFE_ARCHIVE_ENTRY',
      'ENCRYPTED_ARCHIVE',
      'UNSUPPORTED_COMPRESSION',
      'MACROS_NOT_SUPPORTED',
      'TEXT_TOO_LARGE',
    ].includes(code)
  )
    return { code: 'INVALID_DOCUMENT', retryable: false };
  return { code: 'INTERNAL_ERROR', retryable: false };
}

const legacyHooks: IngestionWorkerHooks<ExtractedDocument, IngestionErrorCode> = {
  // Preserve legacy result-owner validation and compatibility; this does not claim new ownership.
  snapshotResult: (result) => result,
  classifyFailure: classifyLegacyIngestionFailure,
};

/** The single lease/heartbeat loop. Construction captures policy functions before asynchronous work. */
function createTick<Result extends object, Failure>(options: OwnedWorkerOptions<Result, Failure>) {
  const { store, extract, workerId, hooks } = options;
  if (
    !hooks ||
    typeof hooks.snapshotResult !== 'function' ||
    typeof hooks.classifyFailure !== 'function'
  )
    throw new Error('Invalid ingestion worker result policy');
  const { snapshotResult, classifyFailure } = hooks;
  const leaseMs = options.leaseMs ?? 30_000;
  const heartbeatMs = options.heartbeatMs ?? Math.floor(leaseMs / 3);
  if (
    !workerId ||
    !Number.isSafeInteger(leaseMs) ||
    leaseMs < 100 ||
    leaseMs > 300_000 ||
    !Number.isSafeInteger(heartbeatMs) ||
    heartbeatMs < 25 ||
    heartbeatMs > leaseMs / 2
  )
    throw new Error('Invalid ingestion worker lease configuration');
  let active = false;
  return async (): Promise<boolean> => {
    if (active) throw new Error('This worker already has an active ingestion');
    active = true;
    try {
      const lease = await store.claim(workerId, leaseMs);
      if (!lease) return false;
      const payload = await store.loadPayload(lease);
      if (!payload) return true;
      let leaseLost = false;
      let heartbeatBusy = false;
      let heartbeat = Promise.resolve();
      const timer = setInterval(() => {
        if (heartbeatBusy || leaseLost) return;
        heartbeatBusy = true;
        heartbeat = store
          .heartbeat(lease, leaseMs)
          .then((valid) => {
            if (!valid) leaseLost = true;
          })
          .catch(() => {
            // Unknown lease renewal never grants permission to publish. Reclaim follows expiry.
            leaseLost = true;
          })
          .finally(() => {
            heartbeatBusy = false;
          });
      }, heartbeatMs);
      timer.unref();
      let result: Result | undefined;
      let failure: { readonly code: Failure; readonly retryable: boolean } | undefined;
      try {
        result = snapshotResult(await extract(payload.bytes, payload.mediaType));
      } catch (error) {
        const classified = classifyFailure(error);
        failure = Object.freeze({ code: classified.code, retryable: classified.retryable });
      } finally {
        clearInterval(timer);
        await heartbeat;
      }
      if (leaseLost) return true;
      if (failure) await store.fail(lease, failure.code, failure.retryable);
      else if (result) await store.complete(lease, result);
      return true;
    } finally {
      active = false;
    }
  };
}

/** One bounded extraction at a time. The database remains authoritative for every lease and commit. */
export class IngestionWorker<
  Result extends object = ExtractedDocument,
  Failure = IngestionErrorCode,
> {
  private readonly runTick: () => Promise<boolean>;
  constructor(options: IngestionWorkerOptions<Result, Failure>);
  constructor(options: LegacyWorkerOptions | OwnedWorkerOptions<Result, Failure>) {
    this.runTick =
      options.hooks === undefined
        ? createTick({ ...options, hooks: legacyHooks })
        : createTick(options);
  }
  tick(): Promise<boolean> {
    return this.runTick();
  }
}
