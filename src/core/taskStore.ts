import type { AgentId, TaskPriority, TaskRecord, TaskStatus } from './types';

export interface CreateTaskInput {
  title: string;
  description: string;
  assignedAgent?: AgentId;
  priority?: TaskPriority;
  requestedBy?: string;
}

export class TaskStore {
  private tasks: TaskRecord[] = [];
  private seq = 1;

  create(input: CreateTaskInput): TaskRecord {
    const now = new Date().toISOString();
    const task: TaskRecord = {
      id: `task-${this.seq++}`,
      title: input.title,
      description: input.description,
      status: 'pending',
      priority: input.priority ?? 'normal',
      assignedAgent: input.assignedAgent ?? 'commander',
      requestedBy: input.requestedBy ?? 'user',
      createdAt: now,
      updatedAt: now,
    };
    this.tasks.unshift(task);
    return task;
  }

  list(): TaskRecord[] {
    return [...this.tasks];
  }

  updateStatus(id: string, status: TaskStatus): TaskRecord | undefined {
    const task = this.tasks.find((t) => t.id === id);
    if (!task) return undefined;
    task.status = status;
    task.updatedAt = new Date().toISOString();
    return task;
  }
}
