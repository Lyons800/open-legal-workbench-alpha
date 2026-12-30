import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { IngestionWorker, type IngestionWorkerOptions } from './ingestion-worker.js';
import type { ExtractedDocument, IngestionErrorCode, IngestionWorkerStore } from './workerports.js';
import type { PdfExtractionPort, PdfExtractionResult } from './pdf-extractionports.js';
import { snapshotPdfExtractionResult } from './pdf-ingestion-artifacts.js';
import {
  canonicalPdfParserConfiguration,
  PDF_PARSER_PROFILE_ID,
  PDF_REPRESENTATION_PROFILE,
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_VERSION,
} from '../modules/evidence/index.js';
import { syntheticPdfParserConfiguration } from '../test-support/pdf-parser-configuration.js';

// Compile-time public policy check: PDF results must not select the structurally compatible
// legacy arm when the worker is explicitly specialized, even with legacy failure codes.
type HooklessPdf = {
  store: IngestionWorkerStore<PdfExtractionResult>;
  extract: PdfExtractionPort;
  workerId: string;
};
const pdfSpecializationRequiresHooks: HooklessPdf extends IngestionWorkerOptions<PdfExtractionResult>
  ? false
  : true = true;
void pdfSpecializationRequiresHooks;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((accept) => {
    resolve = accept;
  });
  return { promise, resolve };
}
const hash = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
/** Owned result metadata only, not PDF parsing or runtime acceptance. */
function pdfResult() {
  const text = 'Owned € 🙂 text';
  const configuration = canonicalPdfParserConfiguration(syntheticPdfParserConfiguration(), hash);
  return {
    kind: 'pdf',
    profileId: PDF_PARSER_PROFILE_ID,
    representationProfile: PDF_REPRESENTATION_PROFILE,
    normalizedText: text,
    textSha256: hash(Buffer.from(text)),
    inputSha256: hash(Buffer.from('owned original identity')),
    warnings: [] as string[],
    pages: [
      {
        page: 1,
        startByte: 0,
        endByte: Buffer.byteLength(text),
        textSha256: hash(Buffer.from(text)),
        state: 'text-present',
        warnings: [] as string[],
      },
    ],
    extractorId: PDF_PARSER_EXTRACTOR_ID,
    extractorVersion: PDF_PARSER_VERSION,
    configurationSha256: configuration.sha256,
    configuration,
  } satisfies PdfExtractionResult;
}
const lease = { jobId: 'owned-job', workerId: 'owned-worker', fence: 7 };
function memoryStore<Result = ExtractedDocument, Failure = IngestionErrorCode>() {
  const completed: Result[] = [];
  const failed: { code: Failure; retryable: boolean }[] = [];
  const store: IngestionWorkerStore<Result, Failure> = {
    claim: () => Promise.resolve(lease),
    loadPayload: () =>
      Promise.resolve({
        bytes: Buffer.from('owned original identity'),
        mediaType: 'application/pdf',
      }),
    heartbeat: () => Promise.resolve(true),
    complete: (_lease, result) => {
      completed.push(result);
      return Promise.resolve(true);
    },
    fail: (_lease, code, retryable) => {
      failed.push({ code, retryable });
      return Promise.resolve(true);
    },
  };
  return { store, completed, failed };
}

test(
  'specialized result is captured before finally awaits an in-flight heartbeat',
  { timeout: 2000 },
  async () => {
    const memory = memoryStore();
    const heartbeatStarted = deferred<void>();
    const releaseHeartbeat = deferred<boolean>();
    const extractionReturning = deferred<void>();
    memory.store.heartbeat = () => {
      heartbeatStarted.resolve(undefined);
      return releaseHeartbeat.promise;
    };
    const raw = pdfResult();
    const expected = structuredClone(raw);
    let snapshots = 0;
    const options = Object.assign(
      {
        store: memory.store,
        workerId: 'owned-worker',
        leaseMs: 100,
        heartbeatMs: 25,
        extract: async () => {
          await heartbeatStarted.promise;
          extractionReturning.resolve(undefined);
          return raw;
        },
      },
      {
        hooks: {
          snapshotResult: (result: PdfExtractionResult) => {
            snapshots++;
            return snapshotPdfExtractionResult(result);
          },
          classifyFailure: () => ({ code: 'INTERNAL_ERROR' as const, retryable: false }),
        },
      },
    );
    const pending = new IngestionWorker(options).tick();
    try {
      await extractionReturning.promise;
      // Extraction resolution queues the worker continuation; yield one microtask into its finally.
      await Promise.resolve();
      assert.equal(memory.completed.length, 0);
      raw.normalizedText = 'caller changed result while heartbeat was held';
      raw.warnings.push('PARSER_WARNING_PRESENT');
      raw.pages[0]!.warnings.push('PARSER_WARNING_PRESENT');
    } finally {
      releaseHeartbeat.resolve(true);
      await pending;
    }
    assert.equal(snapshots, 1);
    assert.equal(memory.failed.length, 0);
    assert.equal(memory.completed.length, 1);
    assert.deepEqual(memory.completed[0], expected);
    assert.notEqual(memory.completed[0], raw);
    assert.equal(Object.isFrozen(memory.completed[0]), true);
  },
);

test('legacy failure classification never executes an error code getter', async () => {
  const memory = memoryStore();
  let calls = 0;
  const error = new Error('owned synthetic failure');
  Object.defineProperty(error, 'code', {
    get() {
      calls++;
      return 'EXTRACTION_TIMEOUT';
    },
  });
  const worker = new IngestionWorker({
    store: memory.store,
    workerId: 'owned-worker',
    extract: () => Promise.reject(error),
  });
  await worker.tick();
  assert.equal(calls, 0);
  assert.deepEqual(memory.failed, [{ code: 'INTERNAL_ERROR', retryable: false }]);
  assert.equal(memory.completed.length, 0);
});

const legacyResult: ExtractedDocument = {
  normalizedText: 'owned legacy text',
  warnings: ['owned warning'],
  extractorId: 'owned-synthetic',
  extractorVersion: '1',
};

test('legacy callers retain the existing result fields without supplying hooks', async () => {
  const memory = memoryStore();
  const worker = new IngestionWorker({
    store: memory.store,
    workerId: 'owned-worker',
    extract: () => Promise.resolve(legacyResult),
  });
  assert.equal(await worker.tick(), true);
  assert.deepEqual(memory.completed, [legacyResult]);
  assert.deepEqual(memory.failed, []);
});

for (const [code, expected, retryable] of [
  ['EXTRACTION_TIMEOUT', 'EXTRACTION_TIMEOUT', true],
  ['PARSER_UNAVAILABLE', 'EXTRACTION_UNAVAILABLE', true],
  ['RESOURCE_LIMIT', 'EXTRACTION_UNAVAILABLE', true],
  ['RESOURCE_LIMIT_UNAVAILABLE', 'EXTRACTION_UNAVAILABLE', true],
  ['PARSER_SANDBOX_UNAVAILABLE', 'EXTRACTION_UNAVAILABLE', false],
  ['INVALID_UTF8', 'INVALID_DOCUMENT', false],
  ['UNRECOGNIZED_OWNED_CODE', 'INTERNAL_ERROR', false],
] as const) {
  test('legacy closed classification preserves ' + code, async () => {
    const memory = memoryStore();
    await new IngestionWorker({
      store: memory.store,
      workerId: 'owned-worker',
      extract: () => Promise.reject(Object.assign(new Error('owned legacy failure'), { code })),
    }).tick();
    assert.deepEqual(memory.failed, [{ code: expected, retryable }]);
    assert.deepEqual(memory.completed, []);
  });
}

test('no job or unavailable payload does not extract or leave the active guard set', async () => {
  const memory = memoryStore();
  let claims = 0;
  let extracts = 0;
  memory.store.claim = () => Promise.resolve(claims++ === 0 ? lease : null);
  memory.store.loadPayload = () => Promise.resolve(null);
  const worker = new IngestionWorker({
    store: memory.store,
    workerId: 'owned-worker',
    extract: () => {
      extracts++;
      return Promise.resolve(legacyResult);
    },
  });
  assert.equal(await worker.tick(), true);
  assert.equal(await worker.tick(), false);
  assert.equal(extracts, 0);
  assert.deepEqual(memory.failed, []);
  assert.deepEqual(memory.completed, []);
});

for (const renewal of ['denied', 'rejected'] as const) {
  test(
    'heartbeat ' + renewal + ' suppresses completion after synchronous snapshot',
    { timeout: 2000 },
    async () => {
      const memory = memoryStore<PdfExtractionResult>();
      const started = deferred<void>();
      let snapshots = 0;
      memory.store.heartbeat = () => {
        started.resolve(undefined);
        return renewal === 'denied'
          ? Promise.resolve(false)
          : Promise.reject(new Error('owned renewal outage'));
      };
      const worker = new IngestionWorker<PdfExtractionResult>({
        store: memory.store,
        workerId: 'owned-worker',
        leaseMs: 100,
        heartbeatMs: 25,
        extract: async () => {
          await started.promise;
          return pdfResult();
        },
        hooks: {
          snapshotResult: (result) => {
            snapshots++;
            return snapshotPdfExtractionResult(result);
          },
          classifyFailure: () => ({ code: 'INTERNAL_ERROR', retryable: false }),
        },
      });
      assert.equal(await worker.tick(), true);
      assert.equal(snapshots, 1);
      assert.deepEqual(memory.completed, []);
      assert.deepEqual(memory.failed, []);
    },
  );
}

type PdfFailureIntent = Readonly<{
  legacyCode: IngestionErrorCode;
  pdfErrorCode: 'PDF_CLEANUP_UNCONFIRMED' | 'PDF_INVALID_RESPONSE';
  quarantineRuntime: boolean;
}>;
function closedPdfFailure(error: unknown): { code: PdfFailureIntent; retryable: boolean } {
  const descriptor =
    error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined;
  const code: unknown =
    descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
  const intent: PdfFailureIntent =
    code === 'PDF_CLEANUP_UNCONFIRMED'
      ? {
          legacyCode: 'EXTRACTION_UNAVAILABLE',
          pdfErrorCode: 'PDF_CLEANUP_UNCONFIRMED',
          quarantineRuntime: true,
        }
      : {
          legacyCode: 'INTERNAL_ERROR',
          pdfErrorCode: 'PDF_INVALID_RESPONSE',
          quarantineRuntime: false,
        };
  return Object.freeze({ code: Object.freeze(intent), retryable: false });
}

for (const renewed of [true, false]) {
  test(
    'typed snapshot failure is classified before heartbeat settles: renewed=' + renewed,
    { timeout: 2000 },
    async () => {
      const memory = memoryStore<PdfExtractionResult, PdfFailureIntent>();
      const heartbeatStarted = deferred<void>();
      const heartbeatRelease = deferred<boolean>();
      const classified = deferred<void>();
      memory.store.heartbeat = () => {
        heartbeatStarted.resolve(undefined);
        return heartbeatRelease.promise;
      };
      const error = Object.assign(new Error('owned snapshot refusal'), {
        code: 'PDF_CLEANUP_UNCONFIRMED',
      });
      let observedIntent: PdfFailureIntent | undefined;
      const worker = new IngestionWorker<PdfExtractionResult, PdfFailureIntent>({
        store: memory.store,
        workerId: 'owned-worker',
        leaseMs: 100,
        heartbeatMs: 25,
        extract: async () => {
          await heartbeatStarted.promise;
          return pdfResult();
        },
        hooks: {
          snapshotResult: () => {
            throw error;
          },
          classifyFailure: (failure) => {
            const result = closedPdfFailure(failure);
            observedIntent = result.code;
            classified.resolve(undefined);
            return result;
          },
        },
      });
      const pending = worker.tick();
      try {
        await classified.promise;
        assert.equal(observedIntent?.quarantineRuntime, true);
        assert.equal(memory.failed.length, 0);
        assert.equal(memory.completed.length, 0);
      } finally {
        heartbeatRelease.resolve(renewed);
        await pending;
      }
      // Generic execution carries the intent. Runtime quarantine belongs to the adapter/composition,
      // which must observe it immediately even when a lost lease suppresses database writes.
      assert.deepEqual(
        memory.failed,
        renewed
          ? [
              {
                code: {
                  legacyCode: 'EXTRACTION_UNAVAILABLE',
                  pdfErrorCode: 'PDF_CLEANUP_UNCONFIRMED',
                  quarantineRuntime: true,
                },
                retryable: false,
              },
            ]
          : [],
      );
      assert.deepEqual(memory.completed, []);
    },
  );
}

test('specialized closed failure policy does not execute raw error getters or forward messages', async () => {
  const memory = memoryStore<PdfExtractionResult, PdfFailureIntent>();
  let calls = 0;
  const error = new Error('owned untrusted message never forwarded');
  Object.defineProperty(error, 'code', {
    get() {
      calls++;
      return 'PDF_CLEANUP_UNCONFIRMED';
    },
  });
  await new IngestionWorker<PdfExtractionResult, PdfFailureIntent>({
    store: memory.store,
    workerId: 'owned-worker',
    extract: (): Promise<PdfExtractionResult> => Promise.reject(error),
    hooks: { snapshotResult: snapshotPdfExtractionResult, classifyFailure: closedPdfFailure },
  }).tick();
  assert.equal(calls, 0);
  assert.deepEqual(memory.failed, [
    {
      code: {
        legacyCode: 'INTERNAL_ERROR',
        pdfErrorCode: 'PDF_INVALID_RESPONSE',
        quarantineRuntime: false,
      },
      retryable: false,
    },
  ]);
});

test('constructor captures specialized hook references before later caller mutation', async () => {
  const memory = memoryStore<PdfExtractionResult, PdfFailureIntent>();
  let first = 0;
  let replacement = 0;
  const hooks = {
    snapshotResult: (result: PdfExtractionResult) => {
      first++;
      return snapshotPdfExtractionResult(result);
    },
    classifyFailure: closedPdfFailure,
  };
  const worker = new IngestionWorker<PdfExtractionResult, PdfFailureIntent>({
    store: memory.store,
    workerId: 'owned-worker',
    extract: () => Promise.resolve(pdfResult()),
    hooks,
  });
  hooks.snapshotResult = () => {
    replacement++;
    throw new Error('must not be called');
  };
  await worker.tick();
  assert.equal(first, 1);
  assert.equal(replacement, 0);
  assert.equal(memory.completed.length, 1);
  assert.deepEqual(memory.failed, []);
});

test('reentrant tick refuses and later ticks recover after the owned extraction settles', async () => {
  const memory = memoryStore();
  const started = deferred<void>();
  const extracted = deferred<ExtractedDocument>();
  const worker = new IngestionWorker({
    store: memory.store,
    workerId: 'owned-worker',
    leaseMs: 100,
    heartbeatMs: 25,
    extract: () => {
      started.resolve(undefined);
      return extracted.promise;
    },
  });
  const first = worker.tick();
  try {
    await started.promise;
    await assert.rejects(worker.tick(), /already has an active ingestion/u);
  } finally {
    extracted.resolve(legacyResult);
    await first;
  }
  memory.store.claim = () => Promise.resolve(null);
  assert.equal(await worker.tick(), false);
  assert.equal(memory.completed.length, 1);
});

test('unknown completion outcome is propagated without automatic failure/retry and resets active guard', async () => {
  const memory = memoryStore();
  let completions = 0;
  const error = new Error('owned unknown completion outcome');
  memory.store.complete = () => {
    completions++;
    return Promise.reject(error);
  };
  const worker = new IngestionWorker({
    store: memory.store,
    workerId: 'owned-worker',
    extract: () => Promise.resolve(legacyResult),
  });
  await assert.rejects(worker.tick(), error);
  assert.equal(completions, 1);
  assert.deepEqual(memory.failed, []);
  memory.store.claim = () => Promise.resolve(null);
  assert.equal(await worker.tick(), false);
});

test('invalid lease settings and incomplete specialized policy refuse before any claim', () => {
  const memory = memoryStore();
  for (const settings of [
    { leaseMs: 99, heartbeatMs: 25 },
    { leaseMs: 300001, heartbeatMs: 25 },
    { leaseMs: 100, heartbeatMs: 24 },
    { leaseMs: 100, heartbeatMs: 51 },
  ]) {
    assert.throws(
      () =>
        new IngestionWorker({
          store: memory.store,
          workerId: 'owned-worker',
          extract: () => Promise.resolve(legacyResult),
          ...settings,
        }),
      /lease configuration/u,
    );
  }
  assert.throws(() => {
    Reflect.construct(IngestionWorker, [
      {
        store: memory.store,
        workerId: 'owned-worker',
        extract: () => Promise.resolve(legacyResult),
        hooks: { snapshotResult: (result: ExtractedDocument) => result },
      },
    ]);
  }, /result policy/u);
});

test(
  'failure verdict scalars are captured before the heartbeat await',
  { timeout: 2000 },
  async () => {
    type Failure = 'OWNED_FAILURE' | 'OWNED_OTHER';
    const memory = memoryStore<PdfExtractionResult, Failure>();
    const started = deferred<void>();
    const release = deferred<boolean>();
    const classified = deferred<void>();
    memory.store.heartbeat = () => {
      started.resolve(undefined);
      return release.promise;
    };
    const verdict: { code: Failure; retryable: boolean } = {
      code: 'OWNED_FAILURE',
      retryable: false,
    };
    const worker = new IngestionWorker<PdfExtractionResult, Failure>({
      store: memory.store,
      workerId: 'owned-worker',
      leaseMs: 100,
      heartbeatMs: 25,
      extract: async () => {
        await started.promise;
        throw new Error('owned failure');
      },
      hooks: {
        snapshotResult: snapshotPdfExtractionResult,
        classifyFailure: () => {
          classified.resolve(undefined);
          return verdict;
        },
      },
    });
    const pending = worker.tick();
    try {
      await classified.promise;
      verdict.code = 'OWNED_OTHER';
      verdict.retryable = true;
    } finally {
      release.resolve(true);
      await pending;
    }
    assert.deepEqual(memory.failed, [{ code: 'OWNED_FAILURE', retryable: false }]);
  },
);
