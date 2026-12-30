import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContract, ContractValidationError } from './index.js';
import { parseContract as parseBrowser } from './browser.js';

const id = '10000000-0000-4000-8000-000000000001';
const hash = 'a'.repeat(64);
const profile = {
  id: 'review',
  configurationSha256: hash,
  model: 'synthetic-model',
  processingMode: 'customer-controlled-cloud',
  declaredProcessingLocation: 'Declared synthetic region',
  dataPolicyReference: 'Declared synthetic policy',
  storeResponses: false,
  available: true,
  processingAllowed: false,
  processingReason: 'approval-required',
};
const workspace = {
  reviewId: id,
  inputSetSha256: hash,
  executionEnabled: true,
  supportedInputSet: true,
  profiles: [profile],
  results: [],
  resultsTruncated: false,
  promotions: [],
};
const request = {
  runId: id,
  idempotencyKey: id,
  reviewId: id,
  matterId: id,
  reviewRevision: 0,
  inputSetSha256: hash,
  jurisdictionProfile: 'ireland',
  profileId: 'review',
  configurationSha256: hash,
  requestedModel: 'synthetic-model',
  inputs: [{ documentVersionId: id, extractionVersionId: id, role: 'contract' }],
  criteria: [{ id: 'notice', text: 'Check the Éire 🧾 notice clause.' }],
};

test('new workspace resources preserve disabled history and validate in the CSP interpreter', () => {
  const value = {
    workspace: {
      ...workspace,
      executionEnabled: false,
      profiles: [],
      results: [
        {
          id,
          runId: id,
          createdAt: '2026-10-27T00:00:00Z',
          profileId: 'removed-profile',
          requestedModel: 'historical',
          returnedModel: 'historical-returned',
          criterionCount: 1,
        },
      ],
    },
  };
  assert.deepEqual(parseContract('assessment-workspace-response', value), value);
  assert.deepEqual(parseBrowser('assessment-workspace-response', value), value);
  assert.deepEqual(parseBrowser('assessment-run-request-response', { request }), { request });
});

test('safe profile schemas reject endpoint, credential and account disclosure and invalid bounds', () => {
  for (const field of ['endpoint', 'credentialEnvironmentVariable', 'accountBinding']) {
    assert.throws(
      () =>
        parseContract('assessment-profile-option', { ...profile, [field]: 'synthetic-private' }),
      ContractValidationError,
    );
    assert.throws(() =>
      parseBrowser('assessment-profile-option', { ...profile, [field]: 'synthetic-private' }),
    );
  }
  for (const value of [
    { ...workspace, profiles: Array(17).fill(profile) },
    { ...workspace, promotions: Array(201).fill({}) },
  ])
    assert.throws(() => parseContract('assessment-workspace', value), ContractValidationError);
  assert.throws(
    () => parseContract('assessment-profile-option', { ...profile, storeResponses: true }),
    ContractValidationError,
  );
});

test('frozen request summaries reject raw manifest additions and malformed bindings', () => {
  for (const value of [
    { ...request, manifest: {} },
    { ...request, principalId: id },
    { ...request, inputs: [] },
    { ...request, inputs: [{ ...request.inputs[0], extractionVersionId: 'malformed' }] },
    { ...request, criteria: [{ id: 'notice', text: '   ' }] },
  ]) {
    assert.throws(
      () => parseContract('assessment-run-request-summary', value),
      ContractValidationError,
    );
    assert.throws(() => parseBrowser('assessment-run-request-summary', value));
  }
});
