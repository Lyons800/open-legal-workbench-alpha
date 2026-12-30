import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ProcessingPermissions, type ProcessingPermissionStore } from './processing.js';
import { parseProcessingConfiguration } from '../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';

test('unconfigured processing denies before reading policy or requiring a credential', async () => {
  let reads = 0;
  const store: ProcessingPermissionStore = {
    assessReview() {
      reads++;
      throw new Error('A missing processor must not consult persistence.');
    },
  };
  const permissions = new ProcessingPermissions({ store, profiles: [] });
  assert.deepEqual(await permissions.checkReview('actor', 'matter', 'review', 'missing'), {
    allowed: false,
    reason: 'processor-unavailable',
  });
  assert.equal(reads, 0);
});

test('preflight always selects the current catalog fingerprint and preserves authoritative denial', async () => {
  const profiles = parseProcessingConfiguration(syntheticProcessingConfiguration);
  const expected = profiles[0]!;
  const calls: unknown[] = [];
  const store: ProcessingPermissionStore = {
    assessReview(...args) {
      calls.push(args);
      return Promise.resolve({ allowed: false, reason: 'source-processing-not-approved' });
    },
  };
  const permissions = new ProcessingPermissions({ store, profiles });
  assert.deepEqual(await permissions.checkReview('actor', 'matter', 'review', expected.id), {
    allowed: false,
    reason: 'source-processing-not-approved',
  });
  assert.deepEqual(calls, [
    [
      'actor',
      'matter',
      'review',
      { profileId: expected.id, configurationSha256: expected.configurationSha256 },
    ],
  ]);
  const changed = parseProcessingConfiguration({
    schemaVersion: 1,
    profiles: [{ ...syntheticProcessingConfiguration.profiles[0], accountBinding: 'new-account' }],
  });
  await new ProcessingPermissions({ store, profiles: changed }).checkReview(
    'actor',
    'matter',
    'review',
    expected.id,
  );
  assert.notEqual(changed[0]!.configurationSha256, expected.configurationSha256);
  assert.deepEqual(calls[1], [
    'actor',
    'matter',
    'review',
    { profileId: expected.id, configurationSha256: changed[0]!.configurationSha256 },
  ]);
});
