import {
  assertContract,
  type CreateWorkTaskInput,
  type UpdateWorkTaskInput,
  type WorkTask,
  type WorkTaskSubject,
} from '@open-legal-workbench/contracts';

export type WorkTaskErrorCode =
  'INVALID_WORK_TASK' | 'TASK_OWNER_MISMATCH' | 'TASK_SUBJECT_MISMATCH' | 'REVISION_CONFLICT';

export class WorkTaskError extends Error {
  constructor(readonly code: WorkTaskErrorCode) {
    super(code);
    this.name = 'WorkTaskError';
  }
}

export interface WorkTaskCreationContext {
  readonly matterId: string;
  readonly principalId: string;
  /** Loaded from an authorized matter/review; the request cannot supply a review input digest. */
  readonly subject: WorkTaskSubject;
  readonly createdAt: string;
}
export interface WorkTaskUpdateContext {
  readonly principalId: string;
  readonly updatedAt: string;
}

function textIsValid(text: string): boolean {
  return text.isWellFormed() && !text.includes('\0');
}

/** Trim the displayed title only. Instructions retain exact Unicode and line endings. */
export function normalizeCreateWorkTaskInput(input: CreateWorkTaskInput): CreateWorkTaskInput {
  assertContract('create-work-task-input', input);
  return {
    taskId: input.taskId.toLowerCase(),
    operationId: input.operationId.toLowerCase(),
    title: input.title.trim(),
    instructions: input.instructions,
    dueOn: input.dueOn,
    reviewId: input.reviewId?.toLowerCase() ?? null,
  };
}

export function normalizeUpdateWorkTaskInput(input: UpdateWorkTaskInput): UpdateWorkTaskInput {
  assertContract('update-work-task-input', input);
  return {
    operationId: input.operationId.toLowerCase(),
    expectedRevision: input.expectedRevision,
    title: input.title.trim(),
    instructions: input.instructions,
    status: input.status,
    dueOn: input.dueOn,
  };
}

/** Validate domain invariants after wire decoding, including stored snapshots. */
export function validateWorkTask(task: WorkTask): WorkTask {
  assertContract('work-task', task);
  const createdAt = Date.parse(task.createdAt);
  const updatedAt = Date.parse(task.updatedAt);
  if (
    task.ownerId !== task.createdBy ||
    task.title !== task.title.trim() ||
    !textIsValid(task.title) ||
    !textIsValid(task.instructions) ||
    !Number.isFinite(createdAt) ||
    !Number.isFinite(updatedAt) ||
    updatedAt < createdAt
  )
    throw new WorkTaskError('INVALID_WORK_TASK');
  const subject = Object.freeze({ ...task.subject });
  return Object.freeze({ ...task, subject });
}

/** Current matter/source authorization and atomic operation receipts belong to the application. */
export function createWorkTask(
  input: CreateWorkTaskInput,
  context: WorkTaskCreationContext,
): WorkTask {
  const request = normalizeCreateWorkTaskInput(input);
  if (
    (request.reviewId === null && context.subject.kind !== 'matter') ||
    (request.reviewId !== null &&
      (context.subject.kind !== 'review' || context.subject.reviewId !== request.reviewId))
  )
    throw new WorkTaskError('TASK_SUBJECT_MISMATCH');
  return validateWorkTask({
    schemaVersion: 1,
    id: request.taskId,
    matterId: context.matterId,
    ownerId: context.principalId,
    createdBy: context.principalId,
    subject: { ...context.subject },
    title: request.title,
    instructions: request.instructions,
    status: 'todo',
    dueOn: request.dueOn,
    revision: 1,
    createdAt: context.createdAt,
    updatedAt: context.createdAt,
  });
}

/** Task edits do not approve a review, dispatch an agent, or mutate the immutable subject. */
export function updateWorkTask(
  current: WorkTask,
  input: UpdateWorkTaskInput,
  context: WorkTaskUpdateContext,
): WorkTask {
  const task = validateWorkTask(current);
  const request = normalizeUpdateWorkTaskInput(input);
  if (task.ownerId !== context.principalId) throw new WorkTaskError('TASK_OWNER_MISMATCH');
  if (task.revision !== request.expectedRevision || task.revision === Number.MAX_SAFE_INTEGER)
    throw new WorkTaskError('REVISION_CONFLICT');
  if (Date.parse(context.updatedAt) < Date.parse(task.updatedAt))
    throw new WorkTaskError('INVALID_WORK_TASK');
  return validateWorkTask({
    ...task,
    title: request.title,
    instructions: request.instructions,
    status: request.status,
    dueOn: request.dueOn,
    revision: task.revision + 1,
    updatedAt: context.updatedAt,
  });
}
