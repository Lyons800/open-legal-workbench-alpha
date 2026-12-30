import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cancelRun,
  checkpointRun,
  claimRun,
  completeRun,
  createRun,
  heartbeatRun,
  failRun,
  exhaustRun,
  RunConflict,
} from './domain.js';

const queued = () =>
  createRun({
    id: 'run-a',
    firmId: 'firm-a',
    matterId: 'matter-a',
    subjectId: 'lawyer-a',
    inputSha256: 'a'.repeat(64),
  });
const commit = {
  idempotencyKey: 'operation-a',
  argumentsSha256: 'b'.repeat(64),
  artifactVersionId: 'artifact-a',
};

test('expired workers are fenced after a new claim', () => {
  const first = claimRun(queued(), 'worker-a', 100, 50);
  assert.throws(() => claimRun(first, 'worker-b', 149, 50), RunConflict);
  const second = claimRun(first, 'worker-b', 150, 50);
  assert.equal(second.fence, 2);
  assert.equal(second.attempt, 2);
  assert.throws(() => completeRun(second, 'worker-a', 1, 151, commit), RunConflict);
  assert.equal(completeRun(second, 'worker-b', 2, 151, commit).status, 'completed');
});

test('worker ownership and lease deadlines are checked on heartbeat and commit', () => {
  const run = claimRun(queued(), 'worker-a', 100, 50);
  assert.throws(() => heartbeatRun(run, 'worker-b', 1, 110, 50), RunConflict);
  assert.throws(() => completeRun(run, 'worker-a', 1, 150, commit), RunConflict);
  assert.throws(() => heartbeatRun(run, 'worker-a', 1, 150, 50), RunConflict);
  const renewed = heartbeatRun(run, 'worker-a', 1, 120, 60);
  assert.equal(renewed.lease?.expiresAtMs, 180);
  assert.equal(run.lease?.expiresAtMs, 150);
  assert.throws(() => heartbeatRun(renewed, 'worker-a', 1, 121, 10), RunConflict);
  assert.equal(renewed.revision, 2);
  assert.equal(renewed.lease?.expiresAtMs, 180);
});

test('reusing a worker identity never reuses an expired fencing token', () => {
  const oldAttempt = claimRun(queued(), 'worker-a', 100, 50);
  const newAttempt = claimRun(oldAttempt, 'worker-a', 150, 50);
  assert.throws(() => heartbeatRun(newAttempt, 'worker-a', 1, 151, 50), RunConflict);
  assert.throws(() => completeRun(newAttempt, 'worker-a', 1, 151, commit), RunConflict);
  assert.equal(completeRun(newAttempt, 'worker-a', 2, 151, commit).status, 'completed');
});

test('completion retries are idempotent and cannot reuse a key with changed arguments', () => {
  const active = claimRun(queued(), 'worker-a', 100, 50);
  const done = completeRun(active, 'worker-a', 1, 110, commit);
  assert.equal(completeRun(done, 'worker-a', 1, 160, { ...commit }), done);
  for (const conflict of [
    { ...commit, argumentsSha256: 'c'.repeat(64) },
    { ...commit, artifactVersionId: 'other-artifact' },
    { ...commit, idempotencyKey: 'other-operation' },
  ])
    assert.throws(() => completeRun(done, 'worker-a', 1, 160, conflict), RunConflict);
});

test('cancellation prevents late completion or reacquisition', () => {
  const active = claimRun(queued(), 'worker-a', 100, 50);
  const cancelled = cancelRun(active);
  assert.equal(cancelled.lease, undefined);
  assert.equal(cancelRun(cancelled), cancelled);
  assert.throws(() => completeRun(cancelled, 'worker-a', 1, 110, commit), RunConflict);
  assert.throws(() => claimRun(cancelled, 'worker-b', 200, 50), RunConflict);
  assert.throws(() => heartbeatRun(cancelled, 'worker-a', 1, 110, 50), RunConflict);
  const cancelledQueue = cancelRun(queued());
  assert.equal(cancelledQueue.status, 'cancelled');
  assert.throws(() => claimRun(cancelledQueue, 'worker-a', 100, 50), RunConflict);
});

test('invalid time and lease values fail without mutating the input', () => {
  const run = queued();
  for (const [now, duration] of [
    [-1, 50],
    [100, 0],
    [Number.NaN, 50],
    [Number.MAX_SAFE_INTEGER, 1],
  ]) {
    assert.throws(() => claimRun(run, 'worker-a', now as number, duration as number), RunConflict);
  }
  assert.equal(run.status, 'queued');
  assert.equal(run.revision, 0);
  assert.equal(Object.isFrozen(run), true);
});

test('completed artifacts and leases are frozen snapshots', () => {
  const active = claimRun(queued(), 'worker-a', 100, 50);
  assert.equal(Object.isFrozen(active.lease), true);
  const done = completeRun(active, 'worker-a', 1, 110, commit);
  assert.equal(Object.isFrozen(done.commit), true);
  assert.throws(() => cancelRun(done), RunConflict);
});

test('transient failures release leases, use a new fence and stop after three attempts', () => {
  let run = queued();
  for (let attempt = 1; attempt <= 3; attempt++) {
    const active = claimRun(run, 'worker', attempt * 100, 50);
    assert.equal(active.attempt, attempt);
    run = failRun(active, 'worker', active.fence, attempt * 100 + 1, true);
    assert.equal(run.status, attempt < 3 ? 'queued' : 'failed');
    assert.equal(run.lease, undefined);
    assert.throws(
      () => completeRun(run, 'worker', active.fence, attempt * 100 + 2, commit),
      RunConflict,
    );
  }
  assert.throws(() => claimRun(run, 'worker', 1000, 50), RunConflict);
  assert.throws(() => cancelRun(run), RunConflict);
});

test('deterministic failure is terminal and stale failures cannot change a new owner', () => {
  const first = claimRun(queued(), 'worker-a', 100, 50);
  const next = claimRun(first, 'worker-b', 150, 50);
  assert.throws(() => failRun(next, 'worker-a', first.fence, 151, false), RunConflict);
  const failed = failRun(next, 'worker-b', next.fence, 151, false);
  assert.equal(failed.status, 'failed');
  assert.throws(() => heartbeatRun(failed, 'worker-b', next.fence, 152, 50), RunConflict);
});

test('a crashed final attempt can only exhaust after expiry; lower attempts can still reclaim', () => {
  const first = claimRun(queued(), 'a', 100, 10);
  assert.throws(() => exhaustRun(first, 110), RunConflict);
  const second = claimRun(first, 'b', 110, 10);
  const third = claimRun(second, 'c', 120, 10);
  assert.throws(() => exhaustRun(third, 129), RunConflict);
  assert.equal(exhaustRun(third, 130).status, 'failed');
  assert.throws(() => claimRun(third, 'd', 130, 10), RunConflict);
  assert.throws(() => claimRun(queued(), 'worker', 100, 10, 0), RunConflict);
});

test('checkpoint parks an owned run without marking artifact completion and fences later owners', () => {
  const active = claimRun(queued(), 'worker-a', 100, 50);
  const parked = checkpointRun(active, 'worker-a', active.fence, 110);
  assert.equal(parked.status, 'queued');
  assert.equal(parked.lease, undefined);
  assert.equal(parked.commit, undefined);
  assert.equal(parked.fence, active.fence);
  assert.equal(parked.attempt, active.attempt);
  assert.equal(parked.revision, active.revision + 1);
  assert.equal(Object.isFrozen(parked), true);
  assert.equal(active.status, 'running');
  const resumed = claimRun(parked, 'worker-b', 111, 50);
  assert.equal(resumed.fence, active.fence + 1);
  assert.throws(() => checkpointRun(resumed, 'worker-a', active.fence, 112), RunConflict);
});

test('checkpoint rejects expired, cancelled, completed and unowned work', () => {
  const active = claimRun(queued(), 'worker-a', 100, 50);
  for (const candidate of [
    queued(),
    cancelRun(active),
    completeRun(active, 'worker-a', active.fence, 110, commit),
  ])
    assert.throws(() => checkpointRun(candidate, 'worker-a', active.fence, 120), RunConflict);
  assert.throws(() => checkpointRun(active, 'other-worker', active.fence, 110), RunConflict);
  assert.throws(() => checkpointRun(active, 'worker-a', active.fence, 150), RunConflict);
  assert.throws(() => checkpointRun(active, 'worker-a', active.fence, NaN), RunConflict);
});
