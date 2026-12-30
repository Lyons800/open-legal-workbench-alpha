import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

test('offline backup custody validates envelopes, private paths and failed encryption before publication', async () => {
  const result = await promisify(execFile)(
    'python3',
    ['-B', '-m', 'unittest', 'test_custody.CustodyTests'],
    {
      cwd: fileURLToPath(new URL('../ops/self-host/compose/', import.meta.url)),
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 65536,
    },
  );
  assert.match(result.stderr, /\nOK\s*$/);
});
