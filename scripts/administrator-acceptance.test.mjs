import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

test('offline administrator acceptance preserves exact bindings, private evidence and honest gates', async () => {
  const result = await promisify(execFile)(
    'python3',
    ['-B', '-m', 'unittest', 'test_acceptance.py'],
    {
      cwd: fileURLToPath(new URL('../ops/self-host/compose/', import.meta.url)),
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 65536,
    },
  );
  assert.match(result.stderr, /\nOK\s*$/);
});
