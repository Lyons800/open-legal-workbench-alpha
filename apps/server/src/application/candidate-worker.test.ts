import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  CandidatePreparationWorker,
  CandidatePreparationFailure,
  type CandidateAdapter,
} from './candidate-worker.js';
import type {
  CandidateOutput,
  CandidateProfile,
  CandidateWork,
  CandidateWorkerStore,
} from './candidateports.js';

function fixture() {
  const profile: CandidateProfile = {
    id: 'owned',
    configurationSha256: 'a'.repeat(64),
    candidateBundleDirectory: '/owned/candidate',
    candidateManifestSha256: 'b'.repeat(64),
    readonlyBundleDirectory: '/owned/readonly',
    readonlyManifestSha256: 'c'.repeat(64),
    validatorSourceSha256: 'd'.repeat(64),
  };
  const output: CandidateOutput = {
    rawBytes: new Uint8Array([1]),
    finalBytes: new Uint8Array([2]),
    receipt: {},
  };
  const calls: string[] = [];
  const store: CandidateWorkerStore = {
    claim: () => Promise.resolve({ runId: 'run', workerId: 'worker', fence: 2 }),
    load: () => Promise.resolve({} as CandidateWork),
    heartbeat: () => Promise.resolve(true),
    recordProduced: () => {
      calls.push('produced');
      return Promise.resolve(true);
    },
    publish: () => {
      calls.push('publish');
      return Promise.resolve(null);
    },
    fail: () => {
      calls.push('fail');
      return Promise.resolve(true);
    },
  };
  const prepare: CandidateAdapter = () => Promise.resolve(output);
  return { profile, output, calls, store, prepare };
}
function worker(f: ReturnType<typeof fixture>, prepare = f.prepare) {
  return new CandidatePreparationWorker({
    ...f,
    prepare,
    workerId: 'worker',
    leaseMs: 100,
    heartbeatMs: 25,
  });
}
test('preparation stages bytes before publication and never reruns a recovered output', async () => {
  const f = fixture();
  await worker(f).tick();
  assert.deepEqual(f.calls, ['produced', 'publish']);
  f.calls.length = 0;
  f.store.load = () => Promise.resolve({ produced: f.output } as CandidateWork);
  await worker(f, () => {
    throw new Error('Recovery must not rerun');
  }).tick();
  assert.deepEqual(f.calls, ['publish']);
});
test('lost or uncertain lease aborts work and waits for cleanup without staging', async () => {
  for (const failure of [false, true]) {
    const f = fixture();
    let cleaned = false;
    f.store.heartbeat = () =>
      failure ? Promise.reject(new Error('Synthetic uncertain renewal')) : Promise.resolve(false);
    const prepare: CandidateAdapter = async (_work, _profile, signal) => {
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true }),
      );
      await delay(20);
      cleaned = true;
      return f.output;
    };
    assert.equal(await worker(f, prepare).tick(), true);
    assert.equal(cleaned, true);
    assert.deepEqual(f.calls, []);
  }
});
test('shutdown aborts preparation and no later tick claims work', async () => {
  const f = fixture();
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  let cleaned = false;
  const instance = worker(f, async (_work, _profile, signal) => {
    started();
    await new Promise<void>((resolve) =>
      signal.addEventListener('abort', () => resolve(), { once: true }),
    );
    cleaned = true;
    return f.output;
  });
  const active = instance.tick();
  await ready;
  instance.stop();
  await active;
  assert.equal(cleaned, true);
  assert.deepEqual(f.calls, []);
  assert.equal(await instance.tick(), false);
});
test('unknown staging acknowledgement propagates for durable receipt reconciliation', async () => {
  const f = fixture();
  f.store.recordProduced = () => Promise.reject(new Error('Synthetic lost acknowledgement'));
  await assert.rejects(worker(f).tick(), /lost acknowledgement/);
  assert.deepEqual(f.calls, []);
});
test('adapter failure requests bounded retry but stale staging never publishes', async () => {
  const f = fixture();
  await worker(f, () => Promise.reject(new Error('Synthetic adapter refusal'))).tick();
  assert.deepEqual(f.calls, ['fail']);
  f.calls.length = 0;
  f.store.recordProduced = () => Promise.resolve(false);
  await worker(f).tick();
  assert.deepEqual(f.calls, []);
});

test('deterministic preservation refusal is terminal and operator profile pins are snapshotted', async () => {
  const f = fixture();
  let retryable: boolean | undefined;
  f.store.fail = (_lease, _profile, code, retry) => {
    assert.equal(code, 'VALIDATION_FAILED');
    retryable = retry;
    return Promise.resolve(true);
  };
  await worker(f, () =>
    Promise.reject(new CandidatePreparationFailure('VALIDATION_FAILED', false)),
  ).tick();
  assert.equal(retryable, false);
  const mutable = { ...f.profile };
  f.store.claim = (_worker, _lease, profile) => {
    assert.equal(profile.configurationSha256, f.profile.configurationSha256);
    return Promise.resolve(null);
  };
  const instance = new CandidatePreparationWorker({
    store: f.store,
    profile: mutable,
    prepare: f.prepare,
    workerId: 'owned',
  });
  mutable.configurationSha256 = 'e'.repeat(64);
  assert.equal(await instance.tick(), false);
});
