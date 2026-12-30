import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { parseProcessingConfiguration } from '../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';
import { ModelReviewWorker } from './model-review-worker.js';
import type {
  ModelReviewFailureCode,
  ModelReviewReceipt,
  ModelReviewResponseMetadata,
  ModelReviewWorkerStore,
  PreparedModelReview,
} from './model-reviewports.js';

function fixture(options: { receipt?: boolean; maxBytes?: number; timeout?: number } = {}) {
  const profile = parseProcessingConfiguration({
    schemaVersion: 1,
    profiles: [
      {
        ...syntheticProcessingConfiguration.profiles[0],
        limits: {
          ...syntheticProcessingConfiguration.profiles[0].limits,
          maxResponseBytes: options.maxBytes ?? 100,
          requestTimeoutMs: options.timeout ?? 1000,
        },
        reviewBudget: {
          currency: 'EUR',
          reservationMicros: 100,
          maxOutstandingMicros: 1000,
          maxConcurrentInvocations: 1,
        },
      },
    ],
  })[0]!;
  const lease = {
    runId: 'run',
    workerId: 'worker',
    fence: 1,
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    hasReceipt: options.receipt ?? false,
  };
  const events: string[] = [];
  const receipts: ModelReviewReceipt[] = [];
  const failures: ModelReviewFailureCode[] = [];
  const failureMetadata: (ModelReviewResponseMetadata | undefined)[] = [];
  const prepared: PreparedModelReview = {
    manifest: {} as PreparedModelReview['manifest'],
    invocationId: 'invocation',
    body: 'owned-envelope',
    requestSha256: 'a'.repeat(64),
    sources: [],
  };
  const store: ModelReviewWorkerStore = {
    claim() {
      events.push('claim');
      return Promise.resolve(lease);
    },
    prepareDispatch() {
      events.push('intent-committed');
      return Promise.resolve(prepared);
    },
    heartbeat() {
      return Promise.resolve(true);
    },
    storeReceipt(_lease, receipt) {
      events.push('receipt');
      receipts.push(receipt);
      return Promise.resolve(true);
    },
    parkResponse() {
      events.push('park');
      return Promise.resolve(true);
    },
    fail(_lease, code, metadata) {
      events.push('fail');
      failures.push(code);
      failureMetadata.push(metadata);
      return Promise.resolve(true);
    },
  };
  return { profile, lease, events, receipts, failures, failureMetadata, store };
}

test('dispatch follows committed intent and parks a bounded unvalidated response without assuming usage', async () => {
  const f = fixture();
  const mutable = new Uint8Array([1, 2, 3]);
  const worker = new ModelReviewWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'worker',
    transport: {
      dispatch() {
        f.events.push('dispatch');
        return Promise.resolve({
          body: (async function* () {
            await Promise.resolve();
            yield mutable;
            mutable[0] = 9;
            yield new Uint8Array([4]);
          })(),
        });
      },
    },
  });
  assert.equal(await worker.tick(), true);
  assert.deepEqual(f.events, ['claim', 'intent-committed', 'dispatch', 'receipt', 'park']);
  assert.deepEqual([...f.receipts[0]!.bytes], [1, 2, 3, 4]);
  assert.equal(f.receipts[0]!.usage, undefined);
});

test('receipt recovery parks without preparing or making any transport call', async () => {
  const f = fixture({ receipt: true });
  const worker = new ModelReviewWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'worker',
    transport: {
      dispatch() {
        throw new Error('Must not dispatch recovered receipt');
      },
    },
  });
  assert.equal(await worker.tick(), true);
  assert.deepEqual(f.events, ['claim', 'park']);
});

test('oversized and interrupted bodies are never stored as complete receipts or automatically retried', async () => {
  for (const variant of ['oversize', 'interrupted', 'empty'] as const) {
    const f = fixture({ maxBytes: 2 });
    let calls = 0;
    const worker = new ModelReviewWorker({
      store: f.store,
      profiles: [f.profile],
      workerId: 'worker',
      transport: {
        dispatch() {
          calls++;
          return Promise.resolve({
            body: (async function* () {
              await Promise.resolve();
              if (variant === 'empty') return;
              yield new Uint8Array([1, 2]);
              if (variant === 'interrupted') throw new Error('Synthetic interrupted response');
              yield new Uint8Array([3]);
            })(),
          });
        },
      },
    });
    await worker.tick();
    assert.equal(calls, 1);
    assert.equal(f.receipts.length, 0);
    assert.deepEqual(f.failures, [
      variant === 'oversize'
        ? 'RESPONSE_LIMIT'
        : variant === 'empty'
          ? 'RESPONSE_INVALID'
          : 'DISPATCH_OUTCOME_UNKNOWN',
    ]);
  }
});

test('uncertain heartbeat aborts work and leaves fenced database recovery responsible for its outcome', async () => {
  const f = fixture();
  f.store.heartbeat = () => Promise.reject(new Error('Synthetic database interruption'));
  let aborted = false;
  const worker = new ModelReviewWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'worker',
    leaseMs: 100,
    heartbeatMs: 25,
    transport: {
      dispatch(_request, signal) {
        signal.addEventListener(
          'abort',
          () => {
            aborted = true;
          },
          { once: true },
        );
        return Promise.resolve({
          body: (async function* () {
            await delay(100);
            yield new Uint8Array([1]);
          })(),
        });
      },
    },
  });
  await worker.tick();
  assert.equal(aborted, true);
  assert.equal(f.receipts.length, 0);
  assert.deepEqual(f.failures, []);
});

test('deadline bounds a transport that ignores abort and records no invented zero usage', async () => {
  const f = fixture({ timeout: 1000 });
  let aborted = false;
  const worker = new ModelReviewWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'worker',
    transport: {
      dispatch(_request, signal) {
        signal.addEventListener(
          'abort',
          () => {
            aborted = true;
          },
          { once: true },
        );
        return new Promise(() => {});
      },
    },
  });
  await worker.tick();
  assert.equal(aborted, true);
  assert.equal(f.receipts.length, 0);
  assert.deepEqual(f.failures, ['DISPATCH_OUTCOME_UNKNOWN']);
});

test('lost receipt or checkpoint acknowledgement does not overwrite durable state with an inference failure', async () => {
  for (const boundary of ['storeReceipt', 'parkResponse'] as const) {
    const f = fixture();
    f.store[boundary] = () => Promise.reject(new Error('Synthetic lost acknowledgement'));
    const worker = new ModelReviewWorker({
      store: f.store,
      profiles: [f.profile],
      workerId: 'worker',
      transport: {
        dispatch() {
          return Promise.resolve({
            body: (async function* () {
              await Promise.resolve();
              yield new Uint8Array([1]);
            })(),
          });
        },
      },
    });
    await assert.rejects(worker.tick(), /lost acknowledgement/);
    assert.deepEqual(f.failures, []);
  }
});

test('one worker rejects overlapping ticks while its current request is active', async () => {
  const f = fixture();
  let resolveResponse: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    resolveResponse = resolve;
  });
  const worker = new ModelReviewWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'worker',
    transport: {
      async dispatch() {
        await gate;
        return {
          body: (async function* () {
            await Promise.resolve();
            yield new Uint8Array([1]);
          })(),
        };
      },
    },
  });
  const first = worker.tick();
  await assert.rejects(worker.tick(), /already has an active/);
  resolveResponse!();
  await first;
});

test('an immediate empty-chunk flood cannot grow capture memory or starve cancellation indefinitely', async () => {
  const f = fixture();
  let chunks = 0;
  let returned = false;
  const worker = new ModelReviewWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'worker',
    transport: {
      dispatch() {
        return Promise.resolve({
          body: (async function* () {
            try {
              for (;;) {
                await Promise.resolve();
                chunks++;
                yield new Uint8Array();
              }
            } finally {
              returned = true;
            }
          })(),
        });
      },
    },
  });
  await worker.tick();
  assert.equal(chunks, 65);
  assert.equal(returned, true);
  assert.equal(f.receipts.length, 0);
  assert.deepEqual(f.failures, ['RESPONSE_INVALID']);
});

test('an interrupted response preserves returned request identity and usage for uncertain-outcome reconciliation', async () => {
  const f = fixture();
  const usage = { inputTokens: 19, outputTokens: 3 };
  const worker = new ModelReviewWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'worker',
    transport: {
      dispatch() {
        return Promise.resolve({
          providerRequestId: 'owned-synthetic-request',
          usage,
          body: (async function* () {
            await Promise.resolve();
            yield new Uint8Array([1]);
            throw new Error('Synthetic incomplete body');
          })(),
        });
      },
    },
  });
  await worker.tick();
  assert.equal(f.receipts.length, 0);
  assert.deepEqual(f.failures, ['DISPATCH_OUTCOME_UNKNOWN']);
  assert.deepEqual(f.failureMetadata, [
    { providerRequestId: 'owned-synthetic-request', usage: { inputTokens: 19, outputTokens: 3 } },
  ]);
  usage.inputTokens = 0;
  assert.equal(f.failureMetadata[0]?.usage?.inputTokens, 19);
});
