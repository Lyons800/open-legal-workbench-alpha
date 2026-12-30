import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { parseProcessingCommand, readOperatorJson } from './processing.js';
import { parseProcessingConfiguration } from '../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';

const execute = promisify(execFile);
const commandPath = fileURLToPath(new URL('./processing.js', import.meta.url));
const firmId = '00000000-0000-4000-8000-000000000001';
const principalId = '00000000-0000-4000-8000-000000000002';
const change = {
  operator: 'Synthetic operator',
  firmId,
  profileId: 'synthetic-review',
  configurationSha256: 'a'.repeat(64),
  active: true,
  expectedRevision: 0,
};

test('operator inputs refuse unscoped grants, extra authority and coerced booleans/revisions', () => {
  assert.equal(parseProcessingCommand('set-profile', change).command, 'set-profile');
  assert.equal(
    parseProcessingCommand('set-profile', { ...change, operator: '🧾'.repeat(128) }).command,
    'set-profile',
  );
  for (const input of [
    { ...change, active: 'true' },
    { ...change, expectedRevision: -1 },
    { ...change, expectedRevision: 0.5 },
    { ...change, expectedRevision: Number.MAX_SAFE_INTEGER + 1 },
    { ...change, operator: 'operator\nforged' },
    { ...change, sourceIds: [] },
    { ...change, endpoint: 'https://other.example.invalid' },
    { ...change, configurationSha256: '' },
    { ...change, principalId },
    { ...change, firmId: '' },
  ])
    assert.throws(() => parseProcessingCommand('set-profile', input));
  assert.throws(() => parseProcessingCommand('set-matter', change));
  assert.throws(() => parseProcessingCommand('set-source', change));
  assert.throws(() =>
    parseProcessingCommand('check-review', {
      principalId,
      matterId: firmId,
      reviewId: firmId,
      profileId: 'synthetic-review',
      configurationSha256: 'b'.repeat(64),
    }),
  );
});

test('operator JSON accepts only bounded UTF-8 regular files at explicit absolute paths', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-processing-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const input = join(directory, 'input.json');
  await writeFile(input, JSON.stringify(change));
  assert.deepEqual(await readOperatorJson(input), change);
  await assert.rejects(readOperatorJson('relative.json'));
  await assert.rejects(readOperatorJson(directory));
  await writeFile(input, Buffer.from([0x22, 0xff, 0x22]));
  await assert.rejects(readOperatorJson(input));
  await writeFile(input, ' '.repeat(65_537));
  await assert.rejects(readOperatorJson(input));
});

test('disabled CLI preflight works without a database, model credential or implicit discovery', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-processing-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const input = join(directory, 'input.json');
  await writeFile(
    input,
    JSON.stringify({ principalId, matterId: firmId, reviewId: firmId, profileId: 'missing' }),
  );
  const output = await execute(process.execPath, [commandPath, 'check-review', input], {
    env: { PATH: process.env.PATH },
    timeout: 5000,
  });
  assert.equal(output.stderr, '');
  assert.deepEqual(JSON.parse(output.stdout), {
    allowed: false,
    reason: 'processor-unavailable',
  });
});

test('CLI inspection emits only profile identities; invalid inputs and connection details stay private', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-processing-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = join(directory, 'private-config.json');
  await writeFile(config, JSON.stringify(syntheticProcessingConfiguration));
  const env = { PATH: process.env.PATH, LEGAL_PROCESSOR_CONFIG_FILE: config };
  const output = await execute(process.execPath, [commandPath, 'inspect-config'], {
    env,
    timeout: 5000,
  });
  const profile = parseProcessingConfiguration(syntheticProcessingConfiguration)[0]!;
  assert.deepEqual(JSON.parse(output.stdout), {
    profiles: [{ id: profile.id, configurationSha256: profile.configurationSha256 }],
  });
  assert.equal(output.stderr, '');
  const input = join(directory, 'private-input.json');
  await writeFile(input, JSON.stringify({ ...change, configurationSha256: '0'.repeat(64) }));
  await assert.rejects(
    execute(process.execPath, [commandPath, 'set-profile', input], {
      env: { ...env, LEGAL_ADMIN_DATABASE_URL: 'private-connection-marker' },
      timeout: 5000,
    }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      const result = error as Error & { stdout: string; stderr: string };
      assert.equal(result.stdout, '');
      assert.equal(
        result.stderr,
        'Processing operation refused or unavailable. No policy change is implied.\n',
      );
      return true;
    },
  );
});
