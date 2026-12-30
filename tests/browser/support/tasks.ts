import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import type {
  WorkTask,
  WorkTaskMutation,
  UpdateWorkTaskInput,
} from '@open-legal-workbench/contracts';
import { get, post } from './api.js';

export const taskPath = (task: Pick<WorkTask, 'id' | 'matterId'>) =>
  `/matters/${task.matterId}/tasks/${task.id}`;
export const taskHref = (task: Pick<WorkTask, 'id' | 'matterId'>) =>
  `/?matter=${task.matterId}&view=tasks&task=${task.id}`;
export const taskLink = (page: Page, task: WorkTask) =>
  page
    .getByRole('link', { name: task.title, exact: true })
    .and(page.locator(`a[data-task-id="${task.id}"]`));

export async function createTask(
  page: Page,
  matterId: string,
  options: {
    title: string;
    instructions?: string;
    dueOn?: string | null;
    reviewId?: string | null;
  },
): Promise<WorkTask> {
  return (
    await post(
      page,
      'work-task-mutation',
      `/matters/${matterId}/tasks`,
      {
        taskId: randomUUID(),
        operationId: randomUUID(),
        title: options.title,
        instructions: options.instructions ?? 'Owned manual task instructions.',
        dueOn: options.dueOn ?? null,
        reviewId: options.reviewId ?? null,
      },
      200,
    )
  ).task;
}

export async function currentTask(page: Page, task: WorkTask): Promise<WorkTask> {
  return (await get(page, 'work-task-response', taskPath(task))).task;
}

export async function updateTask(
  page: Page,
  task: WorkTask,
  changes: Partial<Pick<UpdateWorkTaskInput, 'title' | 'instructions' | 'dueOn' | 'status'>>,
): Promise<WorkTaskMutation> {
  return post(
    page,
    'work-task-mutation',
    `${taskPath(task)}/update`,
    {
      operationId: randomUUID(),
      expectedRevision: task.revision,
      title: changes.title ?? task.title,
      instructions: changes.instructions ?? task.instructions,
      dueOn: Object.hasOwn(changes, 'dueOn') ? changes.dueOn : task.dueOn,
      status: changes.status ?? task.status,
    },
    200,
  );
}
