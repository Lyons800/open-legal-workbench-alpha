import type { CreateWorkTaskInput, UpdateWorkTaskInput } from '@open-legal-workbench/contracts';
import type { TaskStore } from './taskports.js';
import { ApplicationError } from './workbench.js';

const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');

export class Tasks {
  constructor(private readonly dependencies: { readonly store: TaskStore }) {}
  async list(principalId: string, matterId?: string) {
    const result = await this.dependencies.store.list(principalId, matterId);
    if (!result) throw unavailable();
    return result;
  }
  async get(principalId: string, matterId: string, taskId: string) {
    const task = await this.dependencies.store.get(principalId, matterId, taskId);
    if (!task) throw unavailable();
    return { task };
  }
  async create(principalId: string, matterId: string, input: CreateWorkTaskInput) {
    const result = await this.dependencies.store.create(principalId, matterId, input);
    if (!result) throw unavailable();
    return result;
  }
  async update(principalId: string, matterId: string, taskId: string, input: UpdateWorkTaskInput) {
    const result = await this.dependencies.store.update(principalId, matterId, taskId, input);
    if (!result) throw unavailable();
    return result;
  }
}
