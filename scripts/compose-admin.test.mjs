import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

test('administrator lifecycle and binary transport pass real Python behavioral tests without Docker', async () => {
  const result = await promisify(execFile)('python3', ['-B', '-m', 'unittest', 'test_admin.py'], {
    cwd: fileURLToPath(new URL('../ops/self-host/compose/', import.meta.url)),
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 65536,
  });
  assert.match(result.stderr, /\nOK\s*$/);
});
