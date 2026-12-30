import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectPdfRuntimeCapability } from './pdf-capability.js';

test('missing PDF runtime produces a fixed unavailable capability without an unconfined fallback', async () => {
  assert.deepEqual(
    await inspectPdfRuntimeCapability(
      '/owned-nonexistent-pdf-runtime',
      '0'.repeat(64),
      'linux-bubblewrap-v1',
    ),
    { available: false, code: 'PDF_RUNTIME_UNAVAILABLE' },
  );
});
