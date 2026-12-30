import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadCandidateProfile, parseCandidateProfile } from './candidate-configuration.js';
const input = {
  id: 'experimental-confined-literal-v1',
  candidateBundleDirectory: '/owned/candidate',
  candidateManifestSha256: 'a'.repeat(64),
  readonlyBundleDirectory: '/owned/readonly',
  readonlyManifestSha256: 'b'.repeat(64),
  validatorSourceSha256: 'c'.repeat(64),
};
test('candidate profile is disabled by default and requires explicit complete operator pins', async () => {
  assert.equal(await loadCandidateProfile({}), undefined);
  await assert.rejects(loadCandidateProfile({ LEGAL_EXPERIMENTAL_CANDIDATES: '1' }));
  await assert.rejects(
    loadCandidateProfile({ LEGAL_CANDIDATE_CONFIG_FILE: '/owned/profile.json' }),
  );
  await assert.rejects(loadCandidateProfile({ LEGAL_MODEL_KEY: 'synthetic' }));
  const profile = parseCandidateProfile(input);
  assert.equal(Object.isFrozen(profile), true);
  assert.match(profile.configurationSha256, /^[a-f0-9]{64}$/);
  for (const override of [
    { id: 'hosted' },
    { candidateBundleDirectory: 'relative' },
    { candidateManifestSha256: 'bad' },
    { unknown: true },
  ])
    assert.throws(() => parseCandidateProfile({ ...input, ...override }));
  assert.notEqual(
    profile.configurationSha256,
    parseCandidateProfile({ ...input, readonlyManifestSha256: 'd'.repeat(64) }).configurationSha256,
  );
});
