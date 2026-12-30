import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalPdfParserConfiguration } from '../modules/evidence/index.js';
import { authoredPdfIngestion, pdfTestHash } from '../test-support/pdf-ingestion.js';
import { IngestionWorker } from './ingestion-worker.js';
import {
  classifyPdfIngestionFailure,
  createProfiledIngestionPolicy,
  PDF_INGESTION_ERROR_CODES,
  pdfFailureForCode,
  snapshotIntakeFailure,
  snapshotProfiledIngestionResult,
  PDF_INTAKE_PROFILE,
  LEGACY_INTAKE_PROFILE,
  type ProfiledIngestionResult,
  type IntakeFailureIntent,
} from './pdf-ingestion-policy.js';
import type { IngestionWorkerStore } from './workerports.js';
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const legacy = () =>
  Promise.resolve({
    normalizedText: 'Owned legacy',
    warnings: [],
    extractorId: 'owned',
    extractorVersion: '1',
  });
for (const code of PDF_INGESTION_ERROR_CODES)
  test('closed PDF failure intent: ' + code, () => {
    const verdict = classifyPdfIngestionFailure(
      Object.assign(new Error('untrusted detail'), { code }),
    );
    assert.equal(verdict.code.pdfErrorCode, code);
    assert.equal(verdict.code.intakeProfile, PDF_INTAKE_PROFILE);
    assert.ok(Object.isFrozen(verdict) && Object.isFrozen(verdict.code));
    assert.deepEqual(snapshotIntakeFailure(verdict.code, verdict.retryable), verdict.code);
    assert.equal(
      verdict.retryable,
      [
        'PDF_TIMEOUT',
        'PDF_RESOURCE_LIMIT',
        'PDF_PARSER_UNAVAILABLE',
        'PDF_RUNTIME_UNAVAILABLE',
      ].includes(code),
    );
    assert.equal(
      verdict.code.runtimeAction,
      code === 'PDF_CLEANUP_UNCONFIRMED'
        ? 'quarantine'
        : ['PDF_PARSER_UNAVAILABLE', 'PDF_RUNTIME_UNAVAILABLE'].includes(code)
          ? 'unavailable'
          : 'none',
    );
    assert.throws(() =>
      snapshotIntakeFailure(
        { ...verdict.code, pdfErrorCode: 'raw parser detail' },
        verdict.retryable,
      ),
    );
    assert.throws(() =>
      snapshotIntakeFailure({ ...verdict.code, errorCode: 'INTERNAL_ERROR' }, verdict.retryable),
    );
    assert.throws(() => snapshotIntakeFailure(verdict.code, !verdict.retryable));
  });
test('failure classifier never executes error getters or retains raw detail', () => {
  let calls = 0;
  const value = Object.defineProperty({}, 'code', {
    get() {
      calls++;
      return 'PDF_TIMEOUT';
    },
  });
  assert.equal(classifyPdfIngestionFailure(value).code.pdfErrorCode, 'PDF_INVALID_RESPONSE');
  assert.equal(calls, 0);
  assert.equal(
    classifyPdfIngestionFailure({ code: 'unknown', message: 'private' }).code.pdfErrorCode,
    'PDF_INVALID_RESPONSE',
  );
});
test('result/failure snapshots reject accessor and sparse nested metadata without dispatch', () => {
  const fixture = authoredPdfIngestion();
  let calls = 0;
  const pages = fixture.result.pages.map((p) => ({ ...p, warnings: [...p.warnings] }));
  Object.defineProperty(pages, '0', {
    get() {
      calls++;
      return fixture.result.pages[0];
    },
    enumerable: true,
  });
  assert.throws(() =>
    snapshotProfiledIngestionResult({
      intakeProfile: PDF_INTAKE_PROFILE,
      extraction: { ...fixture.result, pages },
    }),
  );
  const sparse = fixture.result.pages.map((p) => ({ ...p, warnings: [...p.warnings] }));
  assert.equal(Reflect.deleteProperty(sparse, '0'), true);
  assert.throws(() =>
    snapshotProfiledIngestionResult({
      intakeProfile: PDF_INTAKE_PROFILE,
      extraction: { ...fixture.result, pages: sparse },
    }),
  );
  const failure = pdfFailureForCode('PDF_TIMEOUT');
  const packet = Object.defineProperty({ ...failure.code }, 'errorCode', {
    get() {
      calls++;
      return 'EXTRACTION_TIMEOUT';
    },
    enumerable: true,
  });
  assert.throws(() => snapshotIntakeFailure(packet, true));
  assert.equal(calls, 0);
});
test(
  'runtime quarantine precedes a lost-lease heartbeat and cannot be undone by a throwing notification',
  { timeout: 2000 },
  async () => {
    const fixture = authoredPdfIngestion();
    const heartbeatStarted = deferred<void>(),
      releaseHeartbeat = deferred<boolean>(),
      quarantined = deferred<void>();
    let notify = 0,
      claimed = false,
      completed = 0,
      failed = 0;
    const policy = createProfiledIngestionPolicy({
      legacyExtract: legacy,
      pdfRuntime: {
        configurationSha256: fixture.result.configurationSha256,
        isAvailable: () => true,
        extract: async () => {
          await heartbeatStarted.promise;
          throw Object.assign(new Error('opaque'), { code: 'PDF_CLEANUP_UNCONFIRMED' });
        },
        withdraw: () => {},
        quarantine: () => {
          notify++;
          quarantined.resolve(undefined);
          throw new Error('notification failed');
        },
      },
    });
    const store: IngestionWorkerStore<ProfiledIngestionResult, Readonly<IntakeFailureIntent>> = {
      claim: () => {
        if (claimed || !policy.runtime?.isAvailable()) return Promise.resolve(null);
        claimed = true;
        return Promise.resolve({ jobId: fixture.staging.id, workerId: 'owned', fence: 1 });
      },
      loadPayload: () =>
        Promise.resolve({ bytes: fixture.originalBytes, mediaType: 'application/pdf' }),
      heartbeat: () => {
        heartbeatStarted.resolve(undefined);
        return releaseHeartbeat.promise;
      },
      complete: () => {
        completed++;
        return Promise.resolve(true);
      },
      fail: () => {
        failed++;
        return Promise.resolve(true);
      },
    };
    const worker = new IngestionWorker({
      store,
      workerId: 'owned',
      leaseMs: 1000,
      heartbeatMs: 25,
      extract: policy.extract,
      hooks: policy.hooks,
    });
    const ticking = worker.tick();
    try {
      await quarantined.promise;
      assert.equal(policy.runtime?.isAvailable(), false);
      assert.equal(failed, 0);
    } finally {
      releaseHeartbeat.resolve(false);
    }
    await ticking;
    assert.equal(notify, 1);
    assert.equal(completed, 0);
    assert.equal(failed, 0);
    assert.equal(await store.claim('owned', 1000), null);
    await assert.rejects(policy.extract(fixture.originalBytes, 'application/pdf'));
    assert.equal(notify, 1);
  },
);
for (const code of ['PDF_RUNTIME_UNAVAILABLE', 'PDF_PARSER_UNAVAILABLE'] as const)
  test('runtime withdrawal remains unavailable after ' + code, async () => {
    const fixture = authoredPdfIngestion();
    let notify = 0,
      extracts = 0;
    const policy = createProfiledIngestionPolicy({
      legacyExtract: legacy,
      pdfRuntime: {
        configurationSha256: fixture.result.configurationSha256,
        isAvailable: () => true,
        extract: () => {
          extracts++;
          return Promise.reject(Object.assign(new Error('opaque'), { code }));
        },
        withdraw: () => {
          notify++;
        },
        quarantine: () => {},
      },
    });
    await assert.rejects(policy.extract(fixture.originalBytes, 'application/pdf'));
    assert.equal(policy.runtime?.isAvailable(), false);
    await assert.rejects(policy.extract(fixture.originalBytes, 'application/pdf'));
    assert.equal(extracts, 1);
    assert.ok(notify >= 1);
  });
test('policy binds exact input and configuration before yielding an owned result', async () => {
  const fixture = authoredPdfIngestion();
  const raw = structuredClone(fixture.result);
  const policy = createProfiledIngestionPolicy({
    legacyExtract: legacy,
    pdfRuntime: {
      configurationSha256: fixture.result.configurationSha256,
      isAvailable: () => true,
      extract: () => Promise.resolve(raw),
      withdraw: () => {},
      quarantine: () => {},
    },
  });
  const result = await policy.extract(fixture.originalBytes, 'application/pdf');
  assert.equal(result.intakeProfile, PDF_INTAKE_PROFILE);
  assert.ok(Object.isFrozen(result) && Object.isFrozen(result.extraction));
  const altered = Buffer.from('different original');
  await assert.rejects(policy.extract(altered, 'application/pdf'));
  assert.equal(
    (await policy.extract(Buffer.from('text'), 'text/plain')).intakeProfile,
    LEGACY_INTAKE_PROFILE,
  );
});

for (const scenario of ['initial false', 'true then false', 'throws'] as const)
  test('a single runtime owner cannot resurrect after availability ' + scenario, async () => {
    const fixture = authoredPdfIngestion();
    let status = scenario !== 'initial false',
      throws = false,
      extracts = 0,
      withdrawals = 0;
    const policy = createProfiledIngestionPolicy({
      legacyExtract: legacy,
      pdfRuntime: {
        configurationSha256: fixture.result.configurationSha256,
        isAvailable: () => {
          if (throws) throw new Error('owned availability failure');
          return status;
        },
        extract: () => {
          extracts++;
          return Promise.resolve(fixture.result);
        },
        withdraw: () => {
          withdrawals++;
        },
        quarantine: () => {},
      },
    });
    assert.ok(policy.runtime);
    if (scenario !== 'initial false') assert.equal(policy.runtime.isAvailable(), true);
    if (scenario === 'throws') throws = true;
    else status = false;
    assert.equal(policy.runtime.isAvailable(), false);
    status = true;
    throws = false;
    assert.equal(policy.runtime.isAvailable(), false, 'a new explicitly probed owner is required');
    await assert.rejects(policy.extract(fixture.originalBytes, 'application/pdf'));
    assert.equal(extracts, 0);
    assert.ok(withdrawals >= 1);
  });
test('a valid result from a different exact configuration cannot publish through the pinned policy', async () => {
  const fixture = authoredPdfIngestion();
  const other = canonicalPdfParserConfiguration(
    {
      ...fixture.result.configuration.configuration,
      python: { ...fixture.result.configuration.configuration.python, version: '3.13.6' },
    },
    pdfTestHash,
  );
  const policy = createProfiledIngestionPolicy({
    legacyExtract: legacy,
    pdfRuntime: {
      configurationSha256: fixture.result.configurationSha256,
      isAvailable: () => true,
      extract: () =>
        Promise.resolve({
          ...fixture.result,
          configuration: other,
          configurationSha256: other.sha256,
        }),
      withdraw: () => {},
      quarantine: () => {},
    },
  });
  let failure: unknown;
  try {
    await policy.extract(fixture.originalBytes, 'application/pdf');
    assert.fail('different configuration must reject');
  } catch (error) {
    failure = error;
  }
  const verdict = policy.hooks.classifyFailure(failure);
  assert.equal(verdict.code.pdfErrorCode, 'PDF_INVALID_RESPONSE');
  assert.equal(verdict.retryable, false);
});
