import type {
  CreateWorkTaskInput,
  UpdateWorkTaskInput,
  WorkTask,
  WorkTaskList,
  WorkTaskMutation,
} from '@open-legal-workbench/contracts';

export class TaskConflict extends Error {
  constructor(readonly code: 'TASK_OPERATION_CONFLICT' | 'TASK_EXISTS' | 'TASK_HISTORY_LIMIT') {
    super(code);
    this.name = 'TaskConflict';
  }
}

/** Each operation owns current owner/matter/full-review-lineage authorization and its transaction. */
export interface TaskStore {
  list(principalId: string, matterId?: string): Promise<WorkTaskList | null>;
  get(principalId: string, matterId: string, taskId: string): Promise<WorkTask | null>;
  create(
    principalId: string,
    matterId: string,
    input: CreateWorkTaskInput,
  ): Promise<WorkTaskMutation | null>;
  update(
    principalId: string,
    matterId: string,
    taskId: string,
    input: UpdateWorkTaskInput,
  ): Promise<WorkTaskMutation | null>;
}
