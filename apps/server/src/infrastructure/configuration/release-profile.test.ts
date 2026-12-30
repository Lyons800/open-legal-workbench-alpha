import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertReleaseProfile } from './release-profile.js';

test('the assembled manual profile cannot silently enable development or external execution', () => {
  const profiles = [
    { LEGAL_RELEASE_PROFILE: 'native-manual-v1', LEGAL_PARSER_PROFILE: 'linux-bubblewrap-v1' },
    {
      LEGAL_RELEASE_PROFILE: 'container-manual-v1',
      LEGAL_PARSER_PROFILE: 'linux-container-bubblewrap-v1',
    },
  ];
  for (const supported of profiles) assert.doesNotThrow(() => assertReleaseProfile(supported));
  assert.doesNotThrow(() => assertReleaseProfile({}));
  for (const overrides of [
    { LEGAL_RELEASE_PROFILE: 'future-profile' },
    { LEGAL_PARSER_PROFILE: 'development-subprocess-v1' },
    { LEGAL_DEVELOPMENT_MODE: '1' },
    { LEGAL_ASSESSMENT_EXECUTION: '1' },
    { LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: '1' },
    { LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: '0' },
    { LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: '0' },
    { LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: '1' },
    { LEGAL_PROCESSOR_CONFIG_FILE: '/private/synthetic.json' },
    { LEGAL_EXPERIMENTAL_CANDIDATES: '1' },
    { LEGAL_CANDIDATE_CONFIG_FILE: '/private/synthetic.json' },
    { LEGAL_ADMIN_DATABASE_URL: 'private-owner-connection' },
    { LEGAL_ADMIN_DATABASE_URL_FILE: '/private/owner-secret' },
    { LEGAL_MODEL_SYNTHETIC: 'synthetic-key' },
  ]) {
    for (const supported of profiles)
      assert.throws(() => assertReleaseProfile({ ...supported, ...overrides }), {
        message: 'The release supports only an exact isolated manual profile.',
      });
  }
});

test('native and container manual profiles cannot exchange parser adapters', () => {
  assert.doesNotThrow(() =>
    assertReleaseProfile({
      LEGAL_RELEASE_PROFILE: 'container-manual-v1',
      LEGAL_PARSER_PROFILE: 'linux-container-bubblewrap-v1',
    }),
  );
  for (const [release, parser] of [
    ['native-manual-v1', 'linux-container-bubblewrap-v1'],
    ['container-manual-v1', 'linux-bubblewrap-v1'],
    ['container-manual-v1', 'development-subprocess-v1'],
  ])
    assert.throws(() =>
      assertReleaseProfile({
        LEGAL_RELEASE_PROFILE: release,
        LEGAL_PARSER_PROFILE: parser,
      }),
    );
});
