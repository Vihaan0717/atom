import type { AgentId } from './types';
import type { ReactToolEngine, ReactExecutionResult, ReactExecutionInput } from './reactToolEngine';
import type { TaskRepository } from './repositories';
import type { HybridRetrievalService } from './knowledgeMemoryEngine';
import type { ToolExecutionRepository } from './cap03Repositories';
import type { LearningProposalEngine } from './learningProposalEngine';
import type { ModelRouter, RoutingDecision } from './modelRouter';

export type TaskLifecycleState =
  | 'RECEIVED'
  | 'TRIAGED'
  | 'PLANNED'
  | 'CONTEXT_READY'
  | 'EXECUTING'
  | 'OBSERVING'
  | 'EVALUATING'
  | 'COMPLETED'
  | 'RETRYING'
  | 'ESCALATING'
  | 'NEEDS_APPROVAL'
  | 'FAILED'
  | 'CANCELLED';

export interface TaskLifecycleRecord {
  taskId: string;
  state: TaskLifecycleState;
  agentId: AgentId;
  objective: string;
  preconditions: string[];
  constraints: string[];
  acceptanceCriteria: string[];
  checkpointData?: Record<string, unknown>;
  routingDecision?: RoutingDecision;
  executionId?: string;
  retrievalRunId?: string;
  retryCount: number;
  maxRetries: number;
  finalOutput?: string;
  errorDetails?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CoordinatorTaskInput {
  taskId?: string;
  agentId?: AgentId;
  objective: string;
  preconditions?: string[];
  constraints?: string[];
  acceptanceCriteria?: string[];
  workspaceFiles?: Record<string, string>;
  maxTurns?: number;
  maxRetries?: number;
  memoryEnabled?: boolean;
  memoryScope?: string;
}

export interface TaskLifecycleRepository {
  saveRecord(record: TaskLifecycleRecord): Promise<void>;
  getRecord(taskId: string): Promise<TaskLifecycleRecord | null>;
  updateState(taskId: string, state: TaskLifecycleState, details?: Partial<TaskLifecycleRecord>): Promise<TaskLifecycleRecord | null>;
  listActive(): Promise<TaskLifecycleRecord[]>;
}

export class InMemoryTaskLifecycleRepository implements TaskLifecycleRepository {
  private records = new Map<string, TaskLifecycleRecord>();

  async saveRecord(record: TaskLifecycleRecord): Promise<void> {
    this.records.set(record.taskId, record);
  }

  async getRecord(taskId: string): Promise<TaskLifecycleRecord | null> {
    return this.records.get(taskId) ?? null;
  }

  async updateState(
    taskId: string,
    state: TaskLifecycleState,
    details?: Partial<TaskLifecycleRecord>,
  ): Promise<TaskLifecycleRecord | null> {
    const existing = this.records.get(taskId);
    if (!existing) return null;
    const updated: TaskLifecycleRecord = {
      ...existing,
      ...details,
      state,
      updatedAt: new Date().toISOString(),
    };
    this.records.set(taskId, updated);
    return updated;
  }

  async listActive(): Promise<TaskLifecycleRecord[]> {
    return Array.from(this.records.values()).filter(
      (r) => !['COMPLETED', 'FAILED', 'CANCELLED'].includes(r.state),
    );
  }
}

export class AgentRuntimeCoordinator {
  constructor(
    private readonly reactEngine: ReactToolEngine,
    private readonly lifecycleRepo: TaskLifecycleRepository,
    private readonly taskRepo?: TaskRepository,
    private readonly retrievalService?: HybridRetrievalService,
    private readonly toolExecRepo?: ToolExecutionRepository,
    private readonly learningEngine?: LearningProposalEngine,
    private readonly modelRouter?: ModelRouter,
  ) {}

  async submitTask(input: CoordinatorTaskInput): Promise<TaskLifecycleRecord> {
    const taskId = input.taskId ?? `task-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const agentId = input.agentId ?? 'jarvis';

    // 1. RECEIVED
    const initialRecord: TaskLifecycleRecord = {
      taskId,
      state: 'RECEIVED',
      agentId,
      objective: input.objective,
      preconditions: input.preconditions ?? [],
      constraints: input.constraints ?? [],
      acceptanceCriteria: input.acceptanceCriteria ?? ['Deliver verifiable result for objective'],
      retryCount: 0,
      maxRetries: input.maxRetries ?? 2,
      createdAt: now,
      updatedAt: now,
    };
    await this.lifecycleRepo.saveRecord(initialRecord);

    // 2. TRIAGED - route through ModelRouter if present
    let routingDecision: RoutingDecision | undefined;
    if (this.modelRouter) {
      routingDecision = await this.modelRouter.route({
        taskObjective: input.objective,
        agentId,
      });
    }

    const triaged = await this.lifecycleRepo.updateState(taskId, 'TRIAGED', {
      routingDecision,
    });

    // 3. PLANNED - validate parameters and formulate execution criteria
    const planned = await this.lifecycleRepo.updateState(taskId, 'PLANNED', {
      preconditions: input.preconditions ?? ['Environment initialized'],
      constraints: input.constraints ?? ['Zero paid cloud API calls without owner confirmation'],
    });

    return planned!;
  }

  async executeTask(taskId: string, inputOptions?: Partial<CoordinatorTaskInput>): Promise<{
    record: TaskLifecycleRecord;
    result?: ReactExecutionResult;
  }> {
    const record = await this.lifecycleRepo.getRecord(taskId);
    if (!record) {
      throw new Error(`Task '${taskId}' not found.`);
    }

    if (['COMPLETED', 'CANCELLED'].includes(record.state)) {
      return { record };
    }

    // 4. CONTEXT_READY - verify memory and context readiness
    const contextReady = await this.lifecycleRepo.updateState(taskId, 'CONTEXT_READY');

    // 5. EXECUTING - dispatch through bounded ReactToolEngine
    await this.lifecycleRepo.updateState(taskId, 'EXECUTING');

    const execInput: ReactExecutionInput = {
      taskId: record.taskId,
      agentId: record.agentId,
      objective: record.objective,
      workspaceFiles: inputOptions?.workspaceFiles,
      maxTurns: inputOptions?.maxTurns ?? 6,
      memoryEnabled: inputOptions?.memoryEnabled ?? true,
      memoryScope: inputOptions?.memoryScope ?? `agent:${record.agentId}`,
    };

    let execResult: ReactExecutionResult;
    try {
      execResult = await this.reactEngine.execute(execInput);
    } catch (err) {
      const failed = await this.lifecycleRepo.updateState(taskId, 'FAILED', {
        errorDetails: (err as Error).message,
      });
      return { record: failed! };
    }

    // 6. OBSERVING & EVALUATING
    await this.lifecycleRepo.updateState(taskId, 'OBSERVING', {
      executionId: execResult.execution.id,
      retrievalRunId: execResult.retrievalRunId,
      checkpointData: {
        toolCallCount: execResult.execution.toolCallCount,
        tokensUsed: execResult.execution.tokensUsed,
        turnCount: execResult.execution.turnCount,
      },
    });

    await this.lifecycleRepo.updateState(taskId, 'EVALUATING');

    if (execResult.pendingApproval) {
      const needsApproval = await this.lifecycleRepo.updateState(taskId, 'NEEDS_APPROVAL', {
        errorDetails: `Awaiting owner approval for tool: ${execResult.pendingApproval.toolId}`,
      });
      return { record: needsApproval!, result: execResult };
    }

    if (execResult.execution.status === 'completed') {
      const completed = await this.lifecycleRepo.updateState(taskId, 'COMPLETED', {
        finalOutput: execResult.finalOutput,
      });

      // Non-blocking learning pipeline post-task hook
      if (this.learningEngine) {
        await this.learningEngine.ingestExperience({
          taskId,
          executionId: execResult.execution.id,
          agentId: record.agentId,
          scope: inputOptions?.memoryScope ?? `agent:${record.agentId}`,
          objective: record.objective,
          outcome: 'success',
          toolCallCount: execResult.execution.toolCallCount,
          tokensUsed: execResult.execution.tokensUsed,
        }).catch(() => null);
      }

      return { record: completed!, result: execResult };
    }

    // If budget exhausted or policy blocked, evaluate retry or escalation
    if (execResult.execution.status === 'budget_exhausted' || execResult.execution.status === 'failed') {
      if (record.retryCount < record.maxRetries) {
        const retrying = await this.lifecycleRepo.updateState(taskId, 'RETRYING', {
          retryCount: record.retryCount + 1,
          errorDetails: execResult.execution.errorDetails ?? 'Task execution incomplete; queued for retry.',
        });
        return { record: retrying!, result: execResult };
      }

      const escalating = await this.lifecycleRepo.updateState(taskId, 'ESCALATING', {
        errorDetails: `Execution exceeded retry threshold (${record.maxRetries}). Escalating to stronger tier or owner.`,
      });
      return { record: escalating!, result: execResult };
    }

    if (execResult.execution.status === 'blocked_policy') {
      const failed = await this.lifecycleRepo.updateState(taskId, 'FAILED', {
        errorDetails: execResult.execution.errorDetails ?? 'Execution blocked by security policy.',
      });

      if (this.learningEngine) {
        this.learningEngine.ingestExperience({
          taskId,
          executionId: execResult.execution.id,
          agentId: record.agentId,
          scope: inputOptions?.memoryScope ?? `agent:${record.agentId}`,
          objective: record.objective,
          outcome: 'failed',
          toolCallCount: execResult.execution.toolCallCount,
          tokensUsed: execResult.execution.tokensUsed,
          errorDetails: execResult.execution.errorDetails ?? 'Policy violation',
        }).catch(() => null);
      }

      return { record: failed!, result: execResult };
    }

    const unhandled = await this.lifecycleRepo.updateState(taskId, 'FAILED', {
      errorDetails: `Execution stopped with status: ${execResult.execution.status}`,
    });
    return { record: unhandled!, result: execResult };
  }

  async cancelTask(taskId: string, reason?: string): Promise<TaskLifecycleRecord | null> {
    const record = await this.lifecycleRepo.getRecord(taskId);
    if (!record) return null;
    if (record.executionId) {
      await this.reactEngine.cancelExecution(record.executionId).catch(() => {});
    }
    return this.lifecycleRepo.updateState(taskId, 'CANCELLED', {
      errorDetails: reason ?? 'Cancelled by coordinator request',
    });
  }

  async getStatus(taskId: string): Promise<TaskLifecycleRecord | null> {
    return this.lifecycleRepo.getRecord(taskId);
  }
}
