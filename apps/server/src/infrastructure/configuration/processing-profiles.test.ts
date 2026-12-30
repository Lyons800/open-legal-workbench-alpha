import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  assessmentExecutionEnabled,
  tableAssistanceExecutionEnabled,
  matterAssistanceExecutionEnabled,
  assessmentDatabaseUrl,
  assertNoModelCredentials,
  loadProcessingProfiles,
} from './processing-profiles.js';
import { syntheticProcessingConfiguration } from '../../test-support/processing.js';

test('assessment availability is explicit and API/extraction compositions refuse model credential inheritance', () => {
  assert.equal(assessmentExecutionEnabled({}), false);
  assert.equal(assessmentExecutionEnabled({ LEGAL_ASSESSMENT_EXECUTION: '0' }), false);
  assert.equal(assessmentExecutionEnabled({ LEGAL_ASSESSMENT_EXECUTION: '1' }), true);
  for (const value of ['', 'true', 'yes', '2'])
    assert.throws(() => assessmentExecutionEnabled({ LEGAL_ASSESSMENT_EXECUTION: value }));
  for (const flag of [undefined, '0', '1'])
    assert.throws(() =>
      assessmentExecutionEnabled({
        ...(flag === undefined ? {} : { LEGAL_ASSESSMENT_EXECUTION: flag }),
        LEGAL_MODEL_SYNTHETIC_KEY: 'owned-synthetic',
      }),
    );
  assert.throws(() => assertNoModelCredentials({ LEGAL_MODEL_SYNTHETIC_KEY: 'owned-synthetic' }));
});
test('non-secret catalog loading is bounded and redacts private paths and invalid input', async () => {
  assert.deepEqual(await loadProcessingProfiles({}), []);
  const root = await mkdtemp(join(tmpdir(), 'legal-assessment-config-'));
  try {
    const file = join(root, 'owned.json');
    await writeFile(file, JSON.stringify(syntheticProcessingConfiguration), { mode: 0o600 });
    assert.equal(
      (await loadProcessingProfiles({ LEGAL_PROCESSOR_CONFIG_FILE: file }))[0]?.id,
      'synthetic-review',
    );
    await writeFile(file, '{"ownedPrivateDiagnostic":true}');
    await assert.rejects(
      loadProcessingProfiles({ LEGAL_PROCESSOR_CONFIG_FILE: file }),
      (error: unknown) =>
        error instanceof Error &&
        error.message === 'Invalid processing configuration.' &&
        !error.message.includes(root),
    );
    await assert.rejects(
      loadProcessingProfiles({ LEGAL_PROCESSOR_CONFIG_FILE: join(root, 'absent') }),
      (error: unknown) =>
        error instanceof Error && error.message === 'Invalid processing configuration.',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('assessment database configuration refuses query role overrides without exposing supplied values', () => {
  const good = 'postgresql://legal_workbench_app@localhost/owned?host=%2Ftmp%2Fowned';
  assert.equal(assessmentDatabaseUrl({ LEGAL_DATABASE_URL: good }), good);
  for (const url of [
    undefined,
    'not-a-url',
    'https://legal_workbench_app@localhost/owned',
    'postgresql://synthetic_owner@localhost/owned',
    `${good}&user=synthetic_owner`,
    `${good}&%75ser=synthetic_owner`,
    `${good}&options=-c%20role%3Dsynthetic_owner`,
  ]) {
    assert.throws(
      () => assessmentDatabaseUrl({ LEGAL_DATABASE_URL: url }),
      (error: unknown) =>
        error instanceof Error &&
        error.message === 'The assessment worker requires the restricted application database.',
    );
  }
});

test('cell assistance is separately opted in without enabling existing assessments', () => {
  assert.equal(tableAssistanceExecutionEnabled({}), false);
  assert.equal(tableAssistanceExecutionEnabled({ LEGAL_ASSESSMENT_EXECUTION: '1' }), false);
  assert.equal(
    assessmentExecutionEnabled({ LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: '1' }),
    false,
  );
  assert.equal(
    tableAssistanceExecutionEnabled({ LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: '0' }),
    false,
  );
  assert.equal(
    tableAssistanceExecutionEnabled({ LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: '1' }),
    true,
  );
  for (const value of ['', 'true', '2'])
    assert.throws(() =>
      tableAssistanceExecutionEnabled({ LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: value }),
    );
});

test('matter assistance requires its own opt-in and cannot silently enable other model workflows', () => {
  assert.equal(matterAssistanceExecutionEnabled({}), false);
  assert.equal(
    matterAssistanceExecutionEnabled({
      LEGAL_ASSESSMENT_EXECUTION: '1',
      LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: '1',
    }),
    false,
  );
  assert.equal(
    matterAssistanceExecutionEnabled({ LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: '0' }),
    false,
  );
  assert.equal(
    matterAssistanceExecutionEnabled({ LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: '1' }),
    true,
  );
  assert.equal(
    assessmentExecutionEnabled({ LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: '1' }),
    false,
  );
  assert.equal(
    tableAssistanceExecutionEnabled({ LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: '1' }),
    false,
  );
  for (const value of ['', 'true', '2'])
    assert.throws(() =>
      matterAssistanceExecutionEnabled({ LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: value }),
    );
});
