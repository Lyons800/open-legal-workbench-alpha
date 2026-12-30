import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CreateWorkTaskInput,
  type UpdateWorkTaskInput,
  type WorkTask,
  type WorkTaskMutation,
  type WorkTaskSubject,
} from '@open-legal-workbench/contracts';
import { TaskConflict, type TaskStore } from '../../application/taskports.js';
import {
  createWorkTask,
  updateWorkTask,
  normalizeCreateWorkTaskInput,
  normalizeUpdateWorkTaskInput,
  validateWorkTask,
} from '../../modules/tasks/index.js';
import { databaseNow } from './execution-repository.js';
import { authorizedCase } from './review-repository.js';
import { LEGACY_SOURCE_MEDIA_TYPES } from '../../application/source-profile.js';
import { transaction } from './repository.js';

const valid = (...ids: string[]) =>
  ids.every((id) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id));
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
interface TaskRow {
  id: string;
  matter_id: string;
  owner_id: string;
  created_by: string;
  review_id: string | null;
  input_set_sha256: string | null;
  revision: string;
  created_at: Date;
  updated_at: Date;
  metadata: unknown;
}
type TaskCoordinates = Pick<TaskRow, 'matter_id' | 'owner_id' | 'review_id' | 'input_set_sha256'>;
async function taskCoordinates(client: PoolClient, id: string) {
  const result = await client.query<TaskCoordinates>(
    'SELECT matter_id,owner_id,review_id,input_set_sha256 FROM workbench.work_tasks WHERE id=$1',
    [id],
  );
  return result.rows[0];
}
function sameSubject(coordinates: TaskCoordinates, subject: WorkTaskSubject) {
  return subject.kind === 'matter'
    ? coordinates.review_id === null && coordinates.input_set_sha256 === null
    : coordinates.review_id === subject.reviewId &&
        coordinates.input_set_sha256 === subject.inputSetSha256;
}
function readTask(row: TaskRow): WorkTask {
  assertContract('work-task', row.metadata);
  const task = row.metadata;
  if (
    task.id !== row.id ||
    task.matterId !== row.matter_id ||
    task.ownerId !== row.owner_id ||
    task.createdBy !== row.created_by ||
    task.revision !== Number(row.revision) ||
    task.createdAt !== row.created_at.toISOString() ||
    task.updatedAt !== row.updated_at.toISOString() ||
    (task.subject.kind === 'matter'
      ? row.review_id !== null || row.input_set_sha256 !== null
      : task.subject.reviewId !== row.review_id ||
        task.subject.inputSetSha256 !== row.input_set_sha256)
  )
    throw new Error('Invalid persisted task identity');
  return validateWorkTask(task);
}
async function matterAuthority(client: PoolClient, actor: string, matter: string) {
  const result = await client.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
    [actor, matter],
  );
  return result.rows[0]?.firm_id ?? null;
}
async function subjectAuthority(
  client: PoolClient,
  actor: string,
  matter: string,
  reviewId: string | null,
): Promise<WorkTaskSubject | null> {
  if (reviewId === null) return { kind: 'matter' };
  const review = await authorizedCase(client, actor, matter, reviewId, false);
  return review
    ? { kind: 'review', reviewId: review.id, inputSetSha256: review.inputSetSha256 }
    : null;
}
/** Discover only immutable policy coordinates, then authorize before validating/disclosing content. */
async function authorizedTask(
  client: PoolClient,
  actor: string,
  matter: string,
  id: string,
  write: boolean,
) {
  const found = await client.query<TaskRow>(
    'SELECT * FROM workbench.work_tasks WHERE id=$1 AND matter_id=$2 AND owner_id=$3',
    [id, matter, actor],
  );
  const row = found.rows[0];
  if (!row) return null;
  const subject = await subjectAuthority(client, actor, matter, row.review_id);
  if (!subject || (subject.kind === 'review' && subject.inputSetSha256 !== row.input_set_sha256))
    return null;
  const locked = await client.query<TaskRow>(
    `SELECT * FROM workbench.work_tasks WHERE id=$1 AND matter_id=$2 AND owner_id=$3 ${write ? 'FOR UPDATE' : 'FOR SHARE'}`,
    [id, matter, actor],
  );
  return locked.rows[0] ? readTask(locked.rows[0]) : null;
}
async function lockOperation(client: PoolClient, actor: string, operation: string) {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('work-task-operation:' || $1::text || ':' || $2::text,0))",
    [actor, operation],
  );
}
async function replay(
  client: PoolClient,
  actor: string,
  operationId: string,
  task: WorkTask,
  requestSha256: string,
): Promise<WorkTaskMutation | null> {
  const result = await client.query<{
    task_id: string;
    applied_revision: string;
    request_sha256: string;
  }>(
    'SELECT task_id,applied_revision,request_sha256 FROM workbench.work_task_operations WHERE owner_id=$1 AND operation_id=$2',
    [actor, operationId],
  );
  const previous = result.rows[0];
  if (!previous) return null;
  if (previous.task_id !== task.id || previous.request_sha256 !== requestSha256)
    throw new TaskConflict('TASK_OPERATION_CONFLICT');
  return {
    task,
    receipt: { operationId, taskId: task.id, appliedRevision: Number(previous.applied_revision) },
    replay: true,
  };
}
async function record(
  client: PoolClient,
  task: WorkTask,
  operationId: string,
  requestSha256: string,
  kind: 'create' | 'update',
): Promise<WorkTaskMutation> {
  await client.query(
    'INSERT INTO workbench.work_task_events(task_id,revision,owner_id,operation_id,kind,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
    [task.id, task.revision, task.ownerId, operationId, kind, JSON.stringify(task)],
  );
  await client.query(
    'INSERT INTO workbench.work_task_operations(owner_id,operation_id,task_id,applied_revision,request_sha256) VALUES($1,$2,$3,$4,$5)',
    [task.ownerId, operationId, task.id, task.revision, requestSha256],
  );
  await client.query(
    'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
    [
      randomUUID(),
      `work-task.${kind}`,
      task.id,
      JSON.stringify({
        taskId: task.id,
        matterId: task.matterId,
        ownerId: task.ownerId,
        revision: task.revision,
        operationId,
      }),
    ],
  );
  return {
    task,
    receipt: { operationId, taskId: task.id, appliedRevision: task.revision },
    replay: false,
  };
}

export class TaskRepository implements TaskStore {
  constructor(private readonly pool: Pool) {}
  async list(principalId: string, matterId?: string) {
    if (!valid(principalId, ...(matterId ? [matterId] : []))) return null;
    const actor = principalId.toLowerCase();
    const matter = matterId?.toLowerCase();
    return transaction(this.pool, async (client) => {
      if (matter && !(await matterAuthority(client, actor, matter))) return null;
      const result = await client.query<TaskRow>(
        `SELECT t.* FROM workbench.work_tasks t
        JOIN workbench.firms f ON f.id=t.firm_id AND f.active
        JOIN workbench.principals p ON p.id=$1 AND p.firm_id=f.id AND p.active
        JOIN workbench.matter_memberships mm ON mm.matter_id=t.matter_id AND mm.firm_id=f.id AND mm.principal_id=p.id AND mm.active
        WHERE t.owner_id=p.id AND ($2::uuid IS NULL OR t.matter_id=$2)
        AND (t.review_id IS NULL OR (EXISTS(SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=t.review_id)
          AND NOT EXISTS(SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=t.review_id AND NOT EXISTS(
            SELECT 1 FROM workbench.document_access da
            JOIN workbench.document_versions source ON source.id=da.document_version_id
              AND source.matter_id=da.matter_id AND source.firm_id=da.firm_id
            WHERE da.document_version_id=i.document_version_id
              AND da.matter_id=t.matter_id AND da.firm_id=t.firm_id AND da.principal_id=p.id AND da.active
              AND source.metadata->>'mediaType'=ANY($3::text[])))))
        ORDER BY (t.metadata->>'status'='done'), (t.metadata->>'dueOn') ASC NULLS LAST,t.updated_at DESC,t.id DESC LIMIT 101`,
        [actor, matter ?? null, LEGACY_SOURCE_MEDIA_TYPES],
      );
      const tasks = result.rows.slice(0, 100).map(readTask);
      const output = {
        tasks,
        scope: 'current-principal-owned-authorized' as const,
        limit: 100 as const,
        hasMore: result.rows.length > 100,
        observedAt: new Date(await databaseNow(client)).toISOString(),
      };
      assertContract('work-task-list', output);
      return output;
    });
  }
  async get(principalId: string, matterId: string, taskId: string) {
    if (!valid(principalId, matterId, taskId)) return null;
    const [actor, matter, id] = [principalId, matterId, taskId].map((value) =>
      value.toLowerCase(),
    ) as [string, string, string];
    return transaction(this.pool, async (client) => {
      if (!(await matterAuthority(client, actor, matter))) return null;
      return authorizedTask(client, actor, matter, id, false);
    });
  }
  async create(principalId: string, matterId: string, raw: CreateWorkTaskInput) {
    if (!valid(principalId, matterId)) return null;
    const input = normalizeCreateWorkTaskInput(raw);
    const actor = principalId.toLowerCase();
    const matter = matterId.toLowerCase();
    return transaction(this.pool, async (client) => {
      const firm = await matterAuthority(client, actor, matter);
      if (!firm) return null;
      const subject = await subjectAuthority(client, actor, matter, input.reviewId);
      if (!subject) return null;
      // Read no task content until its immutable ownership and actual source coordinates permit it.
      // An existing ID may name a different subject from the newly submitted create request.
      const before = await taskCoordinates(client, input.taskId);
      let existingSubject = subject;
      if (before) {
        if (before.owner_id !== actor || before.matter_id !== matter) return null;
        const authorized = await subjectAuthority(client, actor, matter, before.review_id);
        if (!authorized || !sameSubject(before, authorized)) return null;
        existingSubject = authorized;
      }
      // New IDs have no row to lock. Serialize creation by ID after source authority and before
      // operation/row locks, so different operation IDs cannot race the primary-key insert.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('work-task-identity:' || $1::text,0))",
        [input.taskId],
      );
      const after = await taskCoordinates(client, input.taskId);
      if (
        after &&
        (after.owner_id !== actor ||
          after.matter_id !== matter ||
          !sameSubject(after, existingSubject))
      )
        return null;
      await lockOperation(client, actor, input.operationId);
      // Authority for this exact immutable subject is already locked above. Do not acquire a new
      // source set after identity/operation locks if another create won with a different subject.
      const rows = after
        ? await client.query<TaskRow>(
            'SELECT * FROM workbench.work_tasks WHERE id=$1 AND matter_id=$2 AND owner_id=$3 FOR UPDATE',
            [input.taskId, matter, actor],
          )
        : null;
      const existing = rows?.rows[0] ? readTask(rows.rows[0]) : null;
      const requestSha256 = hash({ kind: 'create', matterId: matter, ...input });
      if (existing) {
        const previous = await replay(client, actor, input.operationId, existing, requestSha256);
        if (previous) return previous;
        throw new TaskConflict('TASK_EXISTS');
      }
      const collision = await client.query(
        'SELECT 1 FROM workbench.work_task_operations WHERE owner_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      if (collision.rowCount) throw new TaskConflict('TASK_OPERATION_CONFLICT');
      const task = createWorkTask(input, {
        matterId: matter,
        principalId: actor,
        subject,
        createdAt: new Date(await databaseNow(client)).toISOString(),
      });
      await client.query(
        `INSERT INTO workbench.work_tasks(id,matter_id,firm_id,owner_id,created_by,review_id,input_set_sha256,revision,created_at,updated_at,metadata)
        VALUES($1,$2,$3,$4,$4,$5,$6,$7,$8,$8,$9::jsonb)`,
        [
          task.id,
          matter,
          firm,
          actor,
          subject.kind === 'review' ? subject.reviewId : null,
          subject.kind === 'review' ? subject.inputSetSha256 : null,
          task.revision,
          task.createdAt,
          JSON.stringify(task),
        ],
      );
      return record(client, task, input.operationId, requestSha256, 'create');
    });
  }
  async update(principalId: string, matterId: string, taskId: string, raw: UpdateWorkTaskInput) {
    if (!valid(principalId, matterId, taskId)) return null;
    const input = normalizeUpdateWorkTaskInput(raw);
    const [actor, matter, id] = [principalId, matterId, taskId].map((value) =>
      value.toLowerCase(),
    ) as [string, string, string];
    return transaction(this.pool, async (client) => {
      if (!(await matterAuthority(client, actor, matter))) return null;
      // Source authority is acquired before operation/task locks, including on replay.
      const peek = await client.query<{ review_id: string | null }>(
        'SELECT review_id FROM workbench.work_tasks WHERE id=$1 AND matter_id=$2 AND owner_id=$3',
        [id, matter, actor],
      );
      if (!peek.rows[0] || !(await subjectAuthority(client, actor, matter, peek.rows[0].review_id)))
        return null;
      await lockOperation(client, actor, input.operationId);
      const current = await authorizedTask(client, actor, matter, id, true);
      if (!current) return null;
      const requestSha256 = hash({ kind: 'update', matterId: matter, taskId: id, ...input });
      const previous = await replay(client, actor, input.operationId, current, requestSha256);
      if (previous) return previous;
      if (current.revision >= 1000) throw new TaskConflict('TASK_HISTORY_LIMIT');
      const task = updateWorkTask(current, input, {
        principalId: actor,
        updatedAt: new Date(await databaseNow(client)).toISOString(),
      });
      const changed = await client.query(
        'UPDATE workbench.work_tasks SET revision=$3,updated_at=$4,metadata=$5::jsonb WHERE id=$1 AND revision=$2',
        [id, current.revision, task.revision, task.updatedAt, JSON.stringify(task)],
      );
      if (changed.rowCount !== 1) throw new TaskConflict('TASK_OPERATION_CONFLICT');
      return record(client, task, input.operationId, requestSha256, 'update');
    });
  }
}
