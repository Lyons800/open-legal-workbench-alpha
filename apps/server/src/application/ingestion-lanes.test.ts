import assert from 'node:assert/strict';
import test from 'node:test';
import { drainIngestionLanes } from './ingestion-lanes.js';

test('a fatal lane error stops polling and waits for an active peer before rejecting', async () => {
  const held = Promise.withResolvers<void>();
  const stopped = Promise.withResolvers<void>();
  let settled = false;
  const drained = drainIngestionLanes(
    [() => held.promise, () => Promise.reject(new Error('Owned lane failure'))],
    () => stopped.resolve(),
  ).finally(() => {
    settled = true;
  });
  await stopped.promise;
  assert.equal(settled, false);
  held.resolve();
  await assert.rejects(drained, /ingestion lane stopped/);
  assert.equal(settled, true);
});
