import type {
  CreateWorkTaskInput,
  UpdateWorkTaskInput,
  WorkTask,
  WorkTaskList,
  WorkTaskMutation,
  WorkTaskStatus,
} from '@open-legal-workbench/contracts';

export const taskStatusNames: Record<WorkTaskStatus, string> = {
  todo: 'To do',
  'in-progress': 'In progress',
  done: 'Done',
};
export type TaskDraft = {
  title: string;
  instructions: string;
  dueOn: string;
  status: WorkTaskStatus;
};
export const blankTaskDraft = (): TaskDraft => ({
  title: '',
  instructions: '',
  dueOn: '',
  status: 'todo',
});
export const taskDraft = (task: WorkTask): TaskDraft => ({
  title: task.title,
  instructions: task.instructions,
  dueOn: task.dueOn ?? '',
  status: task.status,
});
export type TaskCommand =
  | { kind: 'create'; matterId: string; inputSetSha256: string | null; input: CreateWorkTaskInput }
  | {
      kind: 'update';
      matterId: string;
      taskId: string;
      subject: WorkTask['subject'];
      input: UpdateWorkTaskInput;
    };

const mismatch = () => {
  throw new Error('The task response could not be verified. Refresh to check current access.');
};
export function validateTask(
  task: WorkTask,
  principalId: string,
  matterId?: string | null,
  taskId?: string,
  expected?: WorkTask,
) {
  if (
    task.ownerId !== principalId ||
    task.createdBy !== principalId ||
    (matterId && task.matterId !== matterId) ||
    (taskId && task.id !== taskId)
  )
    mismatch();
  if (
    expected &&
    (task.createdAt !== expected.createdAt ||
      task.revision < expected.revision ||
      !sameTaskSubject(task.subject, expected.subject))
  )
    mismatch();
}
export function sameTaskSubject(left: WorkTask['subject'], right: WorkTask['subject']) {
  return (
    left.kind === right.kind &&
    (left.kind !== 'review' ||
      (right.kind === 'review' &&
        left.reviewId === right.reviewId &&
        left.inputSetSha256 === right.inputSetSha256))
  );
}
export function validateTaskList(list: WorkTaskList, principalId: string, matterId: string | null) {
  const seen = new Set<string>();
  for (const task of list.tasks) {
    validateTask(task, principalId, matterId);
    if (seen.has(task.id)) mismatch();
    seen.add(task.id);
  }
}
/** A replay returns the current task; the receipt belongs to the original command revision. */
export function validateTaskMutation(
  result: WorkTaskMutation,
  command: TaskCommand,
  principalId: string,
) {
  const taskId = command.kind === 'create' ? command.input.taskId : command.taskId;
  const appliedRevision = command.kind === 'create' ? 1 : command.input.expectedRevision + 1;
  validateTask(result.task, principalId, command.matterId, taskId);
  if (
    result.receipt.taskId !== taskId ||
    result.receipt.operationId !== command.input.operationId ||
    result.receipt.appliedRevision !== appliedRevision ||
    result.task.revision < appliedRevision ||
    (!result.replay && result.task.revision !== appliedRevision)
  )
    mismatch();
  if (
    result.task.revision === appliedRevision &&
    (result.task.title !== command.input.title ||
      result.task.instructions !== command.input.instructions ||
      result.task.dueOn !== command.input.dueOn ||
      result.task.status !== (command.kind === 'create' ? 'todo' : command.input.status))
  )
    mismatch();
  if (
    command.kind === 'create' &&
    (command.input.reviewId === null
      ? result.task.subject.kind !== 'matter'
      : result.task.subject.kind !== 'review' ||
        result.task.subject.reviewId !== command.input.reviewId ||
        result.task.subject.inputSetSha256 !== command.inputSetSha256)
  )
    mismatch();
  if (command.kind === 'update' && !sameTaskSubject(result.task.subject, command.subject))
    mismatch();
}
const date = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
export const taskDueDate = (value: string) => date.format(new Date(`${value}T12:00:00Z`));
export function localDate(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
export const isTaskOverdue = (task: WorkTask, today: string) =>
  task.status !== 'done' && task.dueOn !== null && task.dueOn < today;
