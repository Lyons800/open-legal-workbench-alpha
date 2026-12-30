import type { ConfiguredProcessor } from '../processing-configuration.js';
import { setImmediate as yieldToEventLoop } from 'node:timers/promises';
import { normalizeModelResponseMetadata } from '../modules/model-review/index.js';
import type {
  PreparedModelReview,
  ModelReviewFailureCode,
  ModelReviewReceipt,
  ModelReviewResponseMetadata,
  ModelReviewTransport,
  ModelReviewWorkerStore,
} from './model-reviewports.js';

class CaptureFailure extends Error {
  constructor(readonly code: ModelReviewFailureCode) {
    super(code);
  }
}

/** Stop waiting even if a faulty adapter ignores abort; its remote outcome still stays unknown. */
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void work.catch(() => undefined);
    return Promise.reject(new CaptureFailure('DISPATCH_OUTCOME_UNKNOWN'));
  }
  return new Promise<T>((accept, reject) => {
    const abort = () => reject(new CaptureFailure('DISPATCH_OUTCOME_UNKNOWN'));
    signal.addEventListener('abort', abort, { once: true });
    void work.then(accept, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

/** Retain at most the configured byte cap; never decode, validate or log untrusted body bytes. */
async function capture(
  body: AsyncIterable<Uint8Array>,
  maximum: number,
  signal: AbortSignal,
): Promise<Uint8Array> {
  const bytes = new Uint8Array(maximum);
  let length = 0;
  let emptyChunks = 0;
  let reads = 0;
  const iterator = body[Symbol.asyncIterator]();
  let complete = false;
  try {
    while (true) {
      // A faulty adapter may resolve every next() in the same microtask turn. Let cancellation,
      // deadlines and lease heartbeats run even while a stream produces immediate tiny chunks.
      if (++reads % 64 === 0) await yieldToEventLoop(undefined, { signal });
      const part = await abortable(Promise.resolve(iterator.next()), signal);
      if (signal.aborted) throw new CaptureFailure('DISPATCH_OUTCOME_UNKNOWN');
      if (part.done) {
        complete = true;
        break;
      }
      if (!(part.value instanceof Uint8Array)) throw new CaptureFailure('RESPONSE_INVALID');
      if (part.value.byteLength === 0) {
        if (++emptyChunks > 64) throw new CaptureFailure('RESPONSE_INVALID');
        continue;
      }
      emptyChunks = 0;
      if (part.value.byteLength > maximum - length) throw new CaptureFailure('RESPONSE_LIMIT');
      bytes.set(part.value, length);
      length += part.value.byteLength;
    }
  } finally {
    if (!complete) {
      // An uncooperative iterator must not keep this worker holding a lease indefinitely.
      try {
        void Promise.resolve(iterator.return?.()).catch(() => undefined);
      } catch {
        /* no payload diagnostics */
      }
    }
  }
  if (length === 0) throw new CaptureFailure('RESPONSE_INVALID');
  return bytes.slice(0, length);
}

/** A bounded single-invocation review worker. Database transactions own authority and dispatch intent. */
export class ModelReviewWorker<Request = PreparedModelReview> {
  private active = false;
  private readonly leaseMs: number;
  private readonly heartbeatMs: number;
  constructor(
    private readonly options: {
      readonly store: ModelReviewWorkerStore<Request>;
      readonly profiles: readonly ConfiguredProcessor[];
      readonly transport: ModelReviewTransport<Request>;
      readonly workerId: string;
      readonly leaseMs?: number;
      readonly heartbeatMs?: number;
    },
  ) {
    this.leaseMs = options.leaseMs ?? 30_000;
    this.heartbeatMs = options.heartbeatMs ?? Math.floor(this.leaseMs / 3);
    if (
      !options.workerId ||
      !Number.isSafeInteger(this.leaseMs) ||
      this.leaseMs < 100 ||
      this.leaseMs > 300_000 ||
      !Number.isSafeInteger(this.heartbeatMs) ||
      this.heartbeatMs < 25 ||
      this.heartbeatMs > this.leaseMs / 2
    )
      throw new Error('Invalid model review worker lease configuration.');
  }

  async tick(): Promise<boolean> {
    if (this.active) throw new Error('This worker already has an active review.');
    this.active = true;
    try {
      const { store, workerId, profiles, transport } = this.options;
      const lease = await store.claim(workerId, this.leaseMs, profiles);
      if (!lease) return false;
      if (lease.hasReceipt) {
        await store.parkResponse(lease);
        return true;
      }
      const profile = profiles.find(
        (item) =>
          item.id === lease.profileId && item.configurationSha256 === lease.configurationSha256,
      );
      if (!profile?.reviewBudget) {
        await store.fail(lease, 'PROCESSOR_UNAVAILABLE');
        return true;
      }
      const prepared = await store.prepareDispatch(lease, profile);
      if (!prepared) return true;
      const controller = new AbortController();
      let leaseLost = false;
      let heartbeatBusy = false;
      let heartbeat = Promise.resolve();
      const timer = setInterval(() => {
        if (heartbeatBusy || leaseLost) return;
        heartbeatBusy = true;
        heartbeat = store
          .heartbeat(lease, this.leaseMs, profile)
          .then((valid) => {
            if (!valid) {
              leaseLost = true;
              controller.abort();
            }
          })
          .catch(() => {
            leaseLost = true;
            controller.abort();
          })
          .finally(() => {
            heartbeatBusy = false;
          });
      }, this.heartbeatMs);
      timer.unref();
      const timeout = setTimeout(() => controller.abort(), profile.limits.requestTimeoutMs);
      try {
        let receipt: ModelReviewReceipt;
        let metadata: ModelReviewResponseMetadata | undefined;
        try {
          // prepareDispatch committed the one dispatch intent and budget hold before this call.
          const response = await abortable(
            transport.dispatch(prepared, controller.signal),
            controller.signal,
          );
          try {
            metadata = normalizeModelResponseMetadata({
              ...(response.httpStatus === undefined ? {} : { httpStatus: response.httpStatus }),
              ...(response.providerRequestId === undefined
                ? {}
                : { providerRequestId: response.providerRequestId }),
              ...(response.usage === undefined ? {} : { usage: response.usage }),
            });
          } catch {
            throw new CaptureFailure('RESPONSE_INVALID');
          }
          const bytes = await capture(
            response.body,
            profile.limits.maxResponseBytes,
            controller.signal,
          );
          receipt = {
            bytes,
            ...metadata,
          };
        } catch (error) {
          controller.abort();
          if (!leaseLost)
            await store.fail(
              lease,
              error instanceof CaptureFailure ? error.code : 'DISPATCH_OUTCOME_UNKNOWN',
              metadata,
            );
          return true;
        }
        // A database acknowledgement can be lost after commit. Do not reinterpret that as an
        // inference failure: leave durable journal inspection to fenced recovery after expiry.
        if (!leaseLost && !controller.signal.aborted && (await store.storeReceipt(lease, receipt)))
          await store.parkResponse(lease);
      } finally {
        clearTimeout(timeout);
        clearInterval(timer);
        await heartbeat;
      }
      return true;
    } finally {
      this.active = false;
    }
  }
}
