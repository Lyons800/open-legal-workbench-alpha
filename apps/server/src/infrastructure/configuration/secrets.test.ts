import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { resolveCompositionSecrets } from './secrets.js';

const execute = promisify(execFile);
const refused = { message: 'Private composition secret configuration refused.' };

test('operator secret files remain separate from runtime credentials and descriptors remain paths', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-operator-secret-'));
  const file = join(directory, 'owned');
  try {
    await writeFile(file, 'postgresql://synthetic-owner@localhost/synthetic', { mode: 0o600 });
    const result = await resolveCompositionSecrets(
      { LEGAL_ADMIN_DATABASE_URL_FILE: file },
      'operator',
    );
    assert.equal(
      result.LEGAL_ADMIN_DATABASE_URL,
      'postgresql://synthetic-owner@localhost/synthetic',
    );
    assert.equal(result.LEGAL_ADMIN_DATABASE_URL_FILE, undefined);
    await assert.rejects(
      resolveCompositionSecrets({ LEGAL_DATABASE_URL_FILE: file }, 'operator'),
      refused,
    );
    await assert.rejects(
      resolveCompositionSecrets(
        { LEGAL_ADMIN_DATABASE_URL: 'direct', LEGAL_ADMIN_DATABASE_URL_FILE: file },
        'operator',
      ),
      refused,
    );
    await assert.rejects(
      resolveCompositionSecrets({ LEGAL_ADMIN_DATABASE_URL_FILE: file }, 'candidate'),
      refused,
    );
    const descriptor = { LEGAL_CANDIDATE_CONFIG_FILE: '/private/descriptor-not-a-secret.json' };
    assert.deepEqual(await resolveCompositionSecrets(descriptor, 'api'), descriptor);
    assert.deepEqual(await resolveCompositionSecrets(descriptor, 'candidate'), descriptor);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('private file secrets preserve exact UTF-8 values, allow one terminal newline, and do not mutate inputs', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-secret-format-'));
  const file = join(directory, 'owned');
  try {
    for (const suffix of ['', '\n', '\r\n']) {
      await writeFile(file, ` é–secret with spaces ${suffix}`, { mode: 0o600 });
      const environment = Object.freeze({ LEGAL_OIDC_CLIENT_SECRET_FILE: file });
      const result = await resolveCompositionSecrets(environment, 'api');
      assert.equal(result.LEGAL_OIDC_CLIENT_SECRET, ' é–secret with spaces ');
      assert.equal(result.LEGAL_OIDC_CLIENT_SECRET_FILE, undefined);
      assert.deepEqual(environment, { LEGAL_OIDC_CLIENT_SECRET_FILE: file });
    }
    await chmod(file, 0o400);
    assert.equal(
      (await resolveCompositionSecrets({ LEGAL_DATABASE_URL_FILE: file }, 'preflight'))
        .LEGAL_DATABASE_URL,
      ' é–secret with spaces ',
    );
    // Existing direct values retain the consuming configuration's validation unchanged.
    const direct = { LEGAL_OIDC_CLIENT_SECRET: '\nexisting-direct-value\n' };
    assert.deepEqual(await resolveCompositionSecrets(direct, 'api'), direct);
  } finally {
    await chmod(file, 0o600).catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
});

test('secret files refuse broad modes, nonregular leaves, symlinks, oversized or malformed values without diagnostics', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-secret-refusal-'));
  const file = join(directory, 'PRIVATE-PATH');
  const resolve = (path: string) =>
    resolveCompositionSecrets({ LEGAL_DATABASE_URL_FILE: path }, 'api');
  try {
    await writeFile(file, 'PRIVATE-CONTENT', { mode: 0o600 });
    for (const mode of [0o644, 0o640, 0o440, 0o666, 0o700, 0o4600]) {
      await chmod(file, mode);
      await assert.rejects(resolve(file), refused);
    }
    await chmod(file, 0o600);
    for (const value of [
      '',
      '\n',
      ' \r\n',
      'PRIVATE\nCONTENT',
      'PRIVATE\rCONTENT',
      'PRIVATE\0CONTENT',
      'PRIVATE\n\n',
      'x'.repeat(16385),
      Buffer.from([0xc3, 0x28]),
    ]) {
      await writeFile(file, value);
      await assert.rejects(resolve(file), refused);
    }
    await writeFile(file, 'x'.repeat(16384));
    assert.equal((await resolve(file)).LEGAL_DATABASE_URL?.length, 16384);
    await symlink(file, join(directory, 'link'));
    await mkdir(join(directory, 'subdirectory'), { mode: 0o700 });
    await execute('/usr/bin/mkfifo', ['-m', '600', join(directory, 'fifo')]);
    for (const path of [
      'relative-PRIVATE-PATH',
      '',
      join(directory, 'absent'),
      join(directory, 'link'),
      join(directory, 'subdirectory'),
      join(directory, 'fifo'),
    ])
      await assert.rejects(resolve(path), refused);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('composition file inputs and assessment credential names are explicit and conflicts never choose a winner', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-secret-scope-'));
  const file = join(directory, 'owned');
  try {
    await writeFile(file, 'synthetic-key', { mode: 0o600 });
    for (const environment of [
      { LEGAL_DATABASE_URL: '', LEGAL_DATABASE_URL_FILE: file },
      { LEGAL_DATABASE_URL: 'same', LEGAL_DATABASE_URL_FILE: file },
      { LEGAL_ADMIN_DATABASE_URL_FILE: file },
      { LEGAL_DATABASE_URL_FILES_FILE: file },
    ])
      await assert.rejects(resolveCompositionSecrets(environment, 'api'), refused);
    for (const composition of ['ingestion', 'preflight'] as const)
      await assert.rejects(
        resolveCompositionSecrets({ LEGAL_OIDC_CLIENT_SECRET_FILE: file }, composition),
        refused,
      );
    const names = ['LEGAL_MODEL_SYNTHETIC_KEY'];
    const resolved = await resolveCompositionSecrets(
      { LEGAL_MODEL_SYNTHETIC_KEY_FILE: file },
      'assessment',
      names,
    );
    assert.equal(resolved.LEGAL_MODEL_SYNTHETIC_KEY, 'synthetic-key');
    for (const environment of [
      { LEGAL_MODEL_UNUSED: 'synthetic' },
      { LEGAL_MODEL_UNUSED_FILE: file },
      { LEGAL_MODEL_SYNTHETIC_KEY: 'synthetic', LEGAL_MODEL_SYNTHETIC_KEY_FILE: file },
    ])
      await assert.rejects(resolveCompositionSecrets(environment, 'assessment', names), refused);
    await assert.rejects(
      resolveCompositionSecrets({}, 'assessment', ['LEGAL_MODEL_A', 'LEGAL_MODEL_A_FILE']),
      refused,
    );
    const legacy = { LEGAL_MODEL_A_FILE: 'existing-direct-credential' };
    assert.deepEqual(
      await resolveCompositionSecrets(legacy, 'assessment', ['LEGAL_MODEL_A_FILE']),
      legacy,
    );
    assert.equal(
      (
        await resolveCompositionSecrets({ LEGAL_MODEL_A_FILE_FILE: file }, 'assessment', [
          'LEGAL_MODEL_A_FILE',
        ])
      ).LEGAL_MODEL_A_FILE,
      'synthetic-key',
    );
    await assert.rejects(resolveCompositionSecrets({}, 'api', names), refused);
    await assert.rejects(resolveCompositionSecrets({}, 'assessment', ['OTHER_SECRET']), refused);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
