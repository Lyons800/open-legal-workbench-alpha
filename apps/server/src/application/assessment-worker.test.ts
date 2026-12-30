import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { AssessmentValidationWorker } from './assessment-worker.js';
import {
  AssessmentProtocolError,
  type AssessmentDraft,
  type AssessmentValidationInput,
  type AssessmentValidationStore,
} from './assessmentports.js';
import { parseProcessingConfiguration } from '../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';

function fixture() {
  const profile = parseProcessingConfiguration(syntheticProcessingConfiguration)[0]!;
  const lease = {
    runId: 'run',
    workerId: 'validator',
    fence: 2,
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    hasReceipt: true,
  };
  const failures: string[] = [];
  let publications = 0;
  const store: AssessmentValidationStore = {
    claimValidation() {
      return Promise.resolve(lease);
    },
    loadValidation() {
      return Promise.resolve({} as AssessmentValidationInput);
    },
    heartbeat() {
      return Promise.resolve(true);
    },
    publish() {
      publications++;
      return Promise.resolve(null);
    },
    failValidation(_lease, _profile, code) {
      failures.push(code);
      return Promise.resolve(true);
    },
  };
  const draft: AssessmentDraft = {
    output: {},
    returnedModel: 'owned',
    providerResponseId: 'resp_owned',
  };
  return { profile, store, failures, draft, publications: () => publications };
}
test('lost publication acknowledgement propagates for receipt-based reconciliation without terminal reclassification', async () => {
  const f = fixture();
  f.store.publish = () => Promise.reject(new Error('Synthetic lost acknowledgement'));
  const worker = new AssessmentValidationWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'validator',
    decodeReceipt: () => f.draft,
  });
  await assert.rejects(worker.tick(), /lost acknowledgement/);
  assert.deepEqual(f.failures, []);
});
test('deterministic refusal terminally fails the retained receipt without publication or transport', async () => {
  const f = fixture();
  const worker = new AssessmentValidationWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'validator',
    decodeReceipt: () => {
      throw new AssessmentProtocolError('PROVIDER_REFUSAL');
    },
  });
  assert.equal(await worker.tick(), true);
  assert.deepEqual(f.failures, ['PROVIDER_REFUSAL']);
  assert.equal(f.publications(), 0);
});
test('uncertain heartbeat discards validation authority before publication', async () => {
  const f = fixture();
  f.store.heartbeat = () => Promise.reject(new Error('Synthetic interruption'));
  f.store.loadValidation = async () => {
    await delay(80);
    return {} as AssessmentValidationInput;
  };
  const worker = new AssessmentValidationWorker({
    store: f.store,
    profiles: [f.profile],
    workerId: 'validator',
    leaseMs: 100,
    heartbeatMs: 25,
    decodeReceipt: () => f.draft,
  });
  await worker.tick();
  assert.equal(f.publications(), 0);
  assert.deepEqual(f.failures, []);
});
