/** Pure transitions. A repository must persist them atomically with revision checks. */
export interface Lease {
  readonly workerId: string;
  readonly token: number;
  readonly expiresAtMs: number;
}

export interface ArtifactCommit {
  readonly idempotencyKey: string;
  readonly argumentsSha256: string;
  readonly artifactVersionId: string;
}

export interface Run {
  readonly id: string;
  readonly firmId: string;
  readonly matterId: string;
  readonly subjectId: string;
  readonly inputSha256: string;
  readonly status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  readonly revision: number;
  readonly fence: number;
  readonly attempt: number;
  readonly lease?: Lease;
  readonly commit?: ArtifactCommit;
}

export class RunConflict extends Error {
  override readonly name = 'RunConflict';
}

export const DEFAULT_MAX_ATTEMPTS = 3;

function validAttemptLimit(value: number): void {
  if (!Number.isSafeInteger(value) || value < 1 || value > 100)
    throw new RunConflict('Invalid attempt limit');
}

function nextRevision(run: Run): number {
  const revision = run.revision + 1;
  if (!Number.isSafeInteger(revision)) throw new RunConflict('Revision exhausted');
  return revision;
}

function validTime(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RunConflict('Invalid clock value');
}

function leaseDeadline(nowMs: number, leaseMs: number): number {
  validTime(nowMs);
  if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0)
    throw new RunConflict('Invalid lease duration');
  const deadline = nowMs + leaseMs;
  validTime(deadline);
  return deadline;
}

export function createRun(input: {
  readonly id: string;
  readonly firmId: string;
  readonly matterId: string;
  readonly subjectId: string;
  readonly inputSha256: string;
}): Run {
  if (Object.values(input).some((value) => !value)) throw new RunConflict('Missing run identity');
  if (!/^[a-f0-9]{64}$/.test(input.inputSha256)) throw new RunConflict('Invalid input digest');
  return Object.freeze({ ...input, status: 'queued', revision: 0, fence: 0, attempt: 0 });
}

export function claimRun(
  run: Run,
  workerId: string,
  nowMs: number,
  leaseMs: number,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
): Run {
  const expiresAtMs = leaseDeadline(nowMs, leaseMs);
  validAttemptLimit(maxAttempts);
  if (!workerId) throw new RunConflict('Missing worker identity');
  if (run.status === 'completed' || run.status === 'cancelled' || run.status === 'failed')
    throw new RunConflict('Run is terminal');
  if (run.lease && run.lease.expiresAtMs > nowMs) throw new RunConflict('Lease is active');
  if (run.attempt >= maxAttempts) throw new RunConflict('Attempts exhausted');
  const token = run.fence + 1;
  if (!Number.isSafeInteger(token)) throw new RunConflict('Fencing token exhausted');
  return Object.freeze({
    ...run,
    status: 'running',
    revision: nextRevision(run),
    fence: token,
    attempt: run.attempt + 1,
    lease: Object.freeze({ workerId, token, expiresAtMs }),
  });
}

export function assertLease(run: Run, workerId: string, token: number, nowMs: number): Lease {
  validTime(nowMs);
  const lease = run.lease;
  if (
    run.status !== 'running' ||
    !lease ||
    lease.workerId !== workerId ||
    lease.token !== token ||
    run.fence !== token ||
    lease.expiresAtMs <= nowMs
  ) {
    throw new RunConflict('Lease is stale or not owned');
  }
  return lease;
}

export function heartbeatRun(
  run: Run,
  workerId: string,
  token: number,
  nowMs: number,
  leaseMs: number,
): Run {
  const lease = assertLease(run, workerId, token, nowMs);
  const expiresAtMs = leaseDeadline(nowMs, leaseMs);
  if (expiresAtMs < lease.expiresAtMs) throw new RunConflict('Heartbeat would shorten lease');
  return Object.freeze({
    ...run,
    revision: nextRevision(run),
    lease: Object.freeze({ ...lease, expiresAtMs }),
  });
}

export function cancelRun(run: Run): Run {
  if (run.status === 'cancelled') return run;
  if (run.status === 'completed' || run.status === 'failed')
    throw new RunConflict('Terminal work cannot be cancelled');
  const { lease: discarded, ...rest } = run;
  void discarded;
  return Object.freeze({ ...rest, status: 'cancelled', revision: nextRevision(run) });
}

/** Park a durable checkpoint without claiming work-product completion or granting a new lease. */
export function checkpointRun(run: Run, workerId: string, token: number, nowMs: number): Run {
  assertLease(run, workerId, token, nowMs);
  const { lease: discarded, ...rest } = run;
  void discarded;
  return Object.freeze({ ...rest, status: 'queued', revision: nextRevision(run) });
}

/** Only an active lease can report failure. A retry releases the lease for a new fenced attempt. */
export function failRun(
  run: Run,
  workerId: string,
  token: number,
  nowMs: number,
  retryable: boolean,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
): Run {
  validAttemptLimit(maxAttempts);
  assertLease(run, workerId, token, nowMs);
  const { lease: discarded, ...rest } = run;
  void discarded;
  return Object.freeze({
    ...rest,
    status: retryable && run.attempt < maxAttempts ? 'queued' : 'failed',
    revision: nextRevision(run),
  });
}

/** A crashed final attempt becomes terminal only after its lease has actually expired. */
export function exhaustRun(run: Run, nowMs: number, maxAttempts = DEFAULT_MAX_ATTEMPTS): Run {
  validTime(nowMs);
  validAttemptLimit(maxAttempts);
  if (
    (run.status !== 'queued' && run.status !== 'running') ||
    run.attempt < maxAttempts ||
    (run.lease && run.lease.expiresAtMs > nowMs)
  )
    throw new RunConflict('Run is not exhausted');
  const { lease: discarded, ...rest } = run;
  void discarded;
  return Object.freeze({ ...rest, status: 'failed', revision: nextRevision(run) });
}

export function completeRun(
  run: Run,
  workerId: string,
  token: number,
  nowMs: number,
  commit: ArtifactCommit,
): Run {
  validTime(nowMs);
  if (
    !commit.idempotencyKey ||
    !commit.artifactVersionId ||
    !/^[a-f0-9]{64}$/.test(commit.argumentsSha256)
  ) {
    throw new RunConflict('Invalid artifact commit');
  }
  if (run.status === 'completed') {
    if (
      run.commit?.idempotencyKey === commit.idempotencyKey &&
      run.commit.argumentsSha256 === commit.argumentsSha256 &&
      run.commit.artifactVersionId === commit.artifactVersionId
    ) {
      return run;
    }
    throw new RunConflict('Conflicting artifact completion');
  }
  assertLease(run, workerId, token, nowMs);
  const { lease: discarded, ...rest } = run;
  void discarded;
  return Object.freeze({
    ...rest,
    status: 'completed',
    revision: nextRevision(run),
    commit: Object.freeze({ ...commit }),
  });
}
