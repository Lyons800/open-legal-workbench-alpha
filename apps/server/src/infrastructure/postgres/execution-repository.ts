import type { Pool, PoolClient } from 'pg';
import {
  cancelRun,
  claimRun,
  completeRun,
  createRun,
  heartbeatRun,
  RunConflict,
  type ArtifactCommit,
  type Run,
} from '../../modules/execution/domain.js';
import { RepositoryAccessDenied, transaction } from './repository.js';

export interface CompletionEvent {
  readonly id: string;
  readonly type: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

export function snapshotRun(run: Run): Run {
  return Object.freeze({
    ...run,
    ...(run.lease ? { lease: Object.freeze({ ...run.lease }) } : {}),
    ...(run.commit ? { commit: Object.freeze({ ...run.commit }) } : {}),
  });
}

export async function assertSubjectAccess(client: PoolClient, run: Run): Promise<void> {
  const access = await client.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_matter($1, $2) AS firm_id',
    [run.subjectId, run.matterId],
  );
  if (access.rows[0]?.firm_id !== run.firmId) throw new RepositoryAccessDenied();
}

export async function databaseNow(client: PoolClient): Promise<number> {
  const clock = await client.query<{ now_ms: string }>(
    'SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::text AS now_ms',
  );
  const now = Number(clock.rows[0]?.now_ms);
  if (!Number.isSafeInteger(now) || now < 0) throw new RunConflict('Invalid database clock');
  return now;
}

/** Caller owns the run row lock. Every adapter uses this one revision/CAS validation. */
export async function persistRunTransition(
  client: PoolClient,
  current: Run,
  next: Run,
): Promise<void> {
  if (next === current) return;
  if (
    next.id !== current.id ||
    next.firmId !== current.firmId ||
    next.matterId !== current.matterId ||
    next.subjectId !== current.subjectId ||
    next.inputSha256 !== current.inputSha256 ||
    next.revision !== current.revision + 1 ||
    !Number.isSafeInteger(next.revision)
  )
    throw new RunConflict('Invalid next revision or identity');
  const updated = await client.query(
    `UPDATE workbench.execution_runs SET snapshot = $3::jsonb, revision = $4
     WHERE id = $1 AND revision = $2`,
    [current.id, current.revision, JSON.stringify(next), next.revision],
  );
  if (updated.rowCount !== 1) throw new RunConflict('Run revision changed');
}

/** Trusted application adapter, not a public authorization or worker API.
 * Source dependencies/approvals still require application reauthorization before any real effect.
 */
export class ExecutionRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: Run): Promise<Run> {
    // Only pristine kernel-created runs may enter the queue.
    const run = createRun({
      id: input.id,
      firmId: input.firmId,
      matterId: input.matterId,
      subjectId: input.subjectId,
      inputSha256: input.inputSha256,
    });
    if (
      input.status !== 'queued' ||
      input.revision !== 0 ||
      input.fence !== 0 ||
      input.attempt !== 0 ||
      input.lease ||
      input.commit
    ) {
      throw new RunConflict('Only a new queued run may be inserted');
    }
    return transaction(this.pool, async (client) => {
      await assertSubjectAccess(client, run);
      await client.query(
        `INSERT INTO workbench.execution_runs(id, firm_id, matter_id, subject_id, revision, snapshot)
         VALUES ($1, $2, $3, $4, 0, $5::jsonb)`,
        [run.id, run.firmId, run.matterId, run.subjectId, JSON.stringify(run)],
      );
      return run;
    });
  }

  /** Internal lookup; callers may not disclose this result without authorization. */
  async get(runId: string): Promise<Run | null> {
    const result = await this.pool.query<{ snapshot: Run }>(
      'SELECT snapshot FROM workbench.execution_runs WHERE id = $1',
      [runId],
    );
    return result.rows[0] ? snapshotRun(result.rows[0].snapshot) : null;
  }

  claim(runId: string, expectedRevision: number, workerId: string, leaseMs: number): Promise<Run> {
    return this.transition(runId, expectedRevision, (run, now) =>
      claimRun(run, workerId, now, leaseMs),
    );
  }

  heartbeat(
    runId: string,
    expectedRevision: number,
    workerId: string,
    token: number,
    leaseMs: number,
  ): Promise<Run> {
    return this.transition(runId, expectedRevision, (run, now) =>
      heartbeatRun(run, workerId, token, now, leaseMs),
    );
  }

  cancel(runId: string, expectedRevision: number): Promise<Run> {
    return this.transition(runId, expectedRevision, (run) => cancelRun(run));
  }

  complete(
    runId: string,
    expectedRevision: number,
    workerId: string,
    token: number,
    commit: ArtifactCommit,
    event: CompletionEvent,
  ): Promise<Run> {
    // Snapshot caller-owned structures before waiting for a row lock.
    const acceptedCommit = { ...commit };
    const acceptedEvent = {
      id: event.id,
      type: event.type,
      payload: JSON.stringify(event.payload),
    };
    if (!acceptedEvent.type || !/^[0-9a-f-]{36}$/i.test(acceptedEvent.id))
      throw new RunConflict('Invalid completion event');
    return this.transition(
      runId,
      expectedRevision,
      (run, now) => completeRun(run, workerId, token, now, acceptedCommit),
      acceptedEvent,
    );
  }

  private async transition(
    runId: string,
    expectedRevision: number,
    change: (current: Run, nowMs: number) => Run,
    event?: { readonly id: string; readonly type: string; readonly payload: string },
  ): Promise<Run> {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
      throw new RunConflict('Invalid expected revision');
    return transaction(this.pool, async (client) => {
      const result = await client.query<{ snapshot: Run }>(
        'SELECT snapshot FROM workbench.execution_runs WHERE id = $1 FOR UPDATE',
        [runId],
      );
      const current = result.rows[0]?.snapshot;
      if (!current) throw new RunConflict('Run does not exist');
      await assertSubjectAccess(client, current);
      const now = await databaseNow(client);
      // Exact duplicate completion may be acknowledged after a response was lost.
      // The kernel rejects any different commit. Cancellation has the same safe no-op property.
      const next = change(current, now);
      if (next === current) return snapshotRun(current);
      if (current.revision !== expectedRevision) throw new RunConflict('Run revision changed');
      await persistRunTransition(client, current, next);
      if (event) {
        await client.query(
          'INSERT INTO workbench.outbox(id, event_type, aggregate_id, payload) VALUES ($1, $2, $3, $4::jsonb)',
          [event.id, event.type, runId, event.payload],
        );
      }
      return snapshotRun(next);
    });
  }
}
