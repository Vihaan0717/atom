import type { AgentId, TaskPriority, TaskRecord, TaskStatus } from './types';
import { normalizeLegacyAgentId } from './agentRegistry';

export interface WorkflowRunRecord {
  id: string;
  taskId: string;
  status: 'pending' | 'in_progress' | 'paused_quota' | 'completed' | 'failed' | 'cancelled';
  currentStep: string;
  retryCount: number;
  startedAt: string;
  completedAt?: string | null;
  failureDetails?: string | null;
}

export interface AgentRunRecord {
  id: string;
  agentId: AgentId;
  workflowId: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  inputSummary: string;
  outputSummary?: string | null;
  startedAt: string;
  completedAt?: string | null;
  errorDetails?: string | null;
}

export type AgentMessageType =
  | 'task.created'
  | 'task.assigned'
  | 'agent.started'
  | 'agent.completed'
  | 'agent.failed'
  | 'agent.needs_input'
  | 'agent.handoff'
  | 'research.completed'
  | 'analysis.completed'
  | 'audit.requested'
  | 'audit.completed'
  | 'workflow.paused'
  | 'workflow.resumed';

export interface AgentMessageRecord {
  id: string;
  taskId: string;
  workflowId: string;
  senderAgent: AgentId;
  receiverAgent: AgentId;
  messageType: AgentMessageType;
  payload: Record<string, unknown>;
  status: 'pending' | 'delivered' | 'failed';
  correlationId: string;
  idempotencyKey: string;
  createdAt: string;
  deliveredAt?: string | null;
}

export interface DecisionRecord {
  id: string;
  taskId: string;
  proposedDecision: string;
  rationale: string;
  evidenceReferences: string[];
  auditOutcome: 'approved' | 'rejected' | 'needs_revision';
  finalStatus: string;
  createdAt: string;
}

export interface TaskRepository {
  create(task: TaskRecord & { assignedWorkflow?: string }): Promise<TaskRecord>;
  getById(id: string): Promise<TaskRecord | null>;
  list(): Promise<TaskRecord[]>;
  updateStatus(id: string, status: TaskStatus): Promise<TaskRecord | null>;
}

export interface WorkflowRepository {
  create(run: WorkflowRunRecord): Promise<WorkflowRunRecord>;
  getByTaskId(taskId: string): Promise<WorkflowRunRecord | null>;
  update(id: string, patch: Partial<WorkflowRunRecord>): Promise<void>;
}

export interface AgentRunRepository {
  create(run: AgentRunRecord): Promise<AgentRunRecord>;
  listByWorkflow(workflowId: string): Promise<AgentRunRecord[]>;
  complete(id: string, outputSummary: string): Promise<void>;
  fail(id: string, errorDetails: string): Promise<void>;
}

export interface AgentMessageRepository {
  save(msg: AgentMessageRecord): Promise<{ saved: boolean; message: AgentMessageRecord }>;
  getById(id: string): Promise<AgentMessageRecord | null>;
  listByTask(taskId: string): Promise<AgentMessageRecord[]>;
  markDelivered(id: string): Promise<void>;
}

export interface DecisionRepository {
  save(decision: DecisionRecord): Promise<DecisionRecord>;
  listByTask(taskId: string): Promise<DecisionRecord[]>;
}

// ============================================================================
// Cloudflare D1 Implementations (Parameterised Prepared Statements)
// ============================================================================

export class D1TaskRepository implements TaskRepository {
  constructor(private readonly db: D1Database) {}

  async create(task: TaskRecord & { assignedWorkflow?: string }): Promise<TaskRecord> {
    await this.db
      .prepare(
        `INSERT INTO tasks (id, title, description, status, priority, assigned_agent, requested_by, assigned_workflow, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        task.id,
        task.title,
        task.description,
        task.status,
        task.priority,
        task.assignedAgent,
        task.requestedBy,
        task.assignedWorkflow ?? null,
        task.createdAt,
        task.updatedAt,
      )
      .run();
    return task;
  }

  async getById(id: string): Promise<TaskRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM tasks WHERE id = ?`)
      .bind(id)
      .first<Record<string, string>>();
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      status: row.status as TaskStatus,
      priority: row.priority as TaskPriority,
      assignedAgent: normalizeLegacyAgentId(row.assigned_agent),
      requestedBy: row.requested_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async list(): Promise<TaskRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM tasks ORDER BY created_at DESC LIMIT 100`)
      .all<Record<string, string>>();
    return (results ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      status: row.status as TaskStatus,
      priority: row.priority as TaskPriority,
      assignedAgent: normalizeLegacyAgentId(row.assigned_agent),
      requestedBy: row.requested_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async updateStatus(id: string, status: TaskStatus): Promise<TaskRecord | null> {
    const now = new Date().toISOString();
    await this.db
      .prepare(`UPDATE tasks SET status = ?, updated_at = ? WHERE id = ?`)
      .bind(status, now, id)
      .run();
    return this.getById(id);
  }
}

export class D1WorkflowRepository implements WorkflowRepository {
  constructor(private readonly db: D1Database) {}

  async create(run: WorkflowRunRecord): Promise<WorkflowRunRecord> {
    await this.db
      .prepare(
        `INSERT INTO workflow_runs (id, task_id, status, current_step, retry_count, started_at, completed_at, failure_details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        run.id,
        run.taskId,
        run.status,
        run.currentStep,
        run.retryCount,
        run.startedAt,
        run.completedAt ?? null,
        run.failureDetails ?? null,
      )
      .run();
    return run;
  }

  async getByTaskId(taskId: string): Promise<WorkflowRunRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM workflow_runs WHERE task_id = ? ORDER BY started_at DESC LIMIT 1`)
      .bind(taskId)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      id: String(row.id),
      taskId: String(row.task_id),
      status: row.status as WorkflowRunRecord['status'],
      currentStep: String(row.current_step),
      retryCount: Number(row.retry_count ?? 0),
      startedAt: String(row.started_at),
      completedAt: row.completed_at ? String(row.completed_at) : null,
      failureDetails: row.failure_details ? String(row.failure_details) : null,
    };
  }

  async update(id: string, patch: Partial<WorkflowRunRecord>): Promise<void> {
    await this.db
      .prepare(
        `UPDATE workflow_runs
         SET status = COALESCE(?, status),
             current_step = COALESCE(?, current_step),
             retry_count = COALESCE(?, retry_count),
             completed_at = COALESCE(?, completed_at),
             failure_details = COALESCE(?, failure_details)
         WHERE id = ?`,
      )
      .bind(
        patch.status ?? null,
        patch.currentStep ?? null,
        patch.retryCount ?? null,
        patch.completedAt ?? null,
        patch.failureDetails ?? null,
        id,
      )
      .run();
  }
}

export class D1AgentRunRepository implements AgentRunRepository {
  constructor(private readonly db: D1Database) {}

  async create(run: AgentRunRecord): Promise<AgentRunRecord> {
    await this.db
      .prepare(
        `INSERT INTO agent_runs (id, agent_id, workflow_id, status, input_summary, output_summary, started_at, completed_at, error_details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        run.id,
        run.agentId,
        run.workflowId,
        run.status,
        run.inputSummary,
        run.outputSummary ?? null,
        run.startedAt,
        run.completedAt ?? null,
        run.errorDetails ?? null,
      )
      .run();
    return run;
  }

  async listByWorkflow(workflowId: string): Promise<AgentRunRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM agent_runs WHERE workflow_id = ? ORDER BY started_at ASC`)
      .bind(workflowId)
      .all<Record<string, unknown>>();
    return (results ?? []).map((row) => ({
      id: String(row.id),
      agentId: normalizeLegacyAgentId(row.agent_id),
      workflowId: String(row.workflow_id),
      status: row.status as AgentRunRecord['status'],
      inputSummary: String(row.input_summary),
      outputSummary: row.output_summary ? String(row.output_summary) : null,
      startedAt: String(row.started_at),
      completedAt: row.completed_at ? String(row.completed_at) : null,
      errorDetails: row.error_details ? String(row.error_details) : null,
    }));
  }

  async complete(id: string, outputSummary: string): Promise<void> {
    await this.db
      .prepare(`UPDATE agent_runs SET status = 'completed', output_summary = ?, completed_at = ? WHERE id = ?`)
      .bind(outputSummary, new Date().toISOString(), id)
      .run();
  }

  async fail(id: string, errorDetails: string): Promise<void> {
    await this.db
      .prepare(`UPDATE agent_runs SET status = 'failed', error_details = ?, completed_at = ? WHERE id = ?`)
      .bind(errorDetails, new Date().toISOString(), id)
      .run();
  }
}

export class D1AgentMessageRepository implements AgentMessageRepository {
  constructor(private readonly db: D1Database) {}

  async save(msg: AgentMessageRecord): Promise<{ saved: boolean; message: AgentMessageRecord }> {
    const existing = await this.db
      .prepare(`SELECT id FROM agent_messages WHERE idempotency_key = ?`)
      .bind(msg.idempotencyKey)
      .first();
    if (existing) {
      return { saved: false, message: msg };
    }

    await this.db
      .prepare(
        `INSERT INTO agent_messages (id, task_id, workflow_id, sender_agent, receiver_agent, message_type, payload, status, correlation_id, idempotency_key, created_at, delivered_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        msg.id,
        msg.taskId,
        msg.workflowId,
        msg.senderAgent,
        msg.receiverAgent,
        msg.messageType,
        JSON.stringify(msg.payload),
        msg.status,
        msg.correlationId,
        msg.idempotencyKey,
        msg.createdAt,
        msg.deliveredAt ?? null,
      )
      .run();
    return { saved: true, message: msg };
  }

  async getById(id: string): Promise<AgentMessageRecord | null> {
    const row = await this.db
      .prepare(
        `SELECT id, task_id, workflow_id, sender_agent, receiver_agent, message_type, payload_json, status, correlation_id, idempotency_key, created_at, delivered_at
         FROM agent_messages WHERE id = ? LIMIT 1`
      )
      .bind(id)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      id: String(row.id),
      taskId: String(row.task_id),
      workflowId: String(row.workflow_id),
      senderAgent: normalizeLegacyAgentId(row.sender_agent),
      receiverAgent: normalizeLegacyAgentId(row.receiver_agent),
      messageType: String(row.message_type) as AgentMessageType,
      payload: JSON.parse(String(row.payload_json)),
      status: String(row.status) as AgentMessageRecord['status'],
      correlationId: String(row.correlation_id),
      idempotencyKey: String(row.idempotency_key),
      createdAt: String(row.created_at),
      deliveredAt: row.delivered_at ? String(row.delivered_at) : undefined,
    };
  }

  async listByTask(taskId: string): Promise<AgentMessageRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM agent_messages WHERE task_id = ? ORDER BY created_at ASC`)
      .bind(taskId)
      .all<Record<string, unknown>>();
    return (results ?? []).map((row) => ({
      id: String(row.id),
      taskId: String(row.task_id),
      workflowId: String(row.workflow_id),
      senderAgent: normalizeLegacyAgentId(row.sender_agent),
      receiverAgent: normalizeLegacyAgentId(row.receiver_agent),
      messageType: String(row.message_type) as AgentMessageType,
      payload: JSON.parse(String(row.payload)) as Record<string, unknown>,
      status: row.status as AgentMessageRecord['status'],
      correlationId: String(row.correlation_id),
      idempotencyKey: String(row.idempotency_key),
      createdAt: String(row.created_at),
      deliveredAt: row.delivered_at ? String(row.delivered_at) : null,
    }));
  }

  async markDelivered(id: string): Promise<void> {
    await this.db
      .prepare(`UPDATE agent_messages SET status = 'delivered', delivered_at = ? WHERE id = ?`)
      .bind(new Date().toISOString(), id)
      .run();
  }
}

export class D1DecisionRepository implements DecisionRepository {
  constructor(private readonly db: D1Database) {}

  async save(decision: DecisionRecord): Promise<DecisionRecord> {
    await this.db
      .prepare(
        `INSERT INTO decisions (id, task_id, proposed_decision, rationale, evidence_references, audit_outcome, final_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        decision.id,
        decision.taskId,
        decision.proposedDecision,
        decision.rationale,
        JSON.stringify(decision.evidenceReferences),
        decision.auditOutcome,
        decision.finalStatus,
        decision.createdAt,
      )
      .run();
    return decision;
  }

  async listByTask(taskId: string): Promise<DecisionRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM decisions WHERE task_id = ? ORDER BY created_at ASC`)
      .bind(taskId)
      .all<Record<string, unknown>>();
    return (results ?? []).map((row) => ({
      id: String(row.id),
      taskId: String(row.task_id),
      proposedDecision: String(row.proposed_decision),
      rationale: String(row.rationale),
      evidenceReferences: JSON.parse(String(row.evidence_references)) as string[],
      auditOutcome: row.audit_outcome as DecisionRecord['auditOutcome'],
      finalStatus: String(row.final_status),
      createdAt: String(row.created_at),
    }));
  }
}

// ============================================================================
// In-Memory Adapters (Exclusively for Unit Tests & Local Fallback)
// ============================================================================

export class InMemoryTaskRepository implements TaskRepository {
  private items: TaskRecord[] = [];
  async create(task: TaskRecord): Promise<TaskRecord> {
    this.items.unshift(task);
    return task;
  }
  async getById(id: string): Promise<TaskRecord | null> {
    return this.items.find((t) => t.id === id) ?? null;
  }
  async list(): Promise<TaskRecord[]> {
    return [...this.items];
  }
  async updateStatus(id: string, status: TaskStatus): Promise<TaskRecord | null> {
    const t = this.items.find((i) => i.id === id);
    if (!t) return null;
    t.status = status;
    t.updatedAt = new Date().toISOString();
    return t;
  }
}

export class InMemoryWorkflowRepository implements WorkflowRepository {
  private items: WorkflowRunRecord[] = [];
  async create(run: WorkflowRunRecord): Promise<WorkflowRunRecord> {
    this.items.unshift(run);
    return run;
  }
  async getByTaskId(taskId: string): Promise<WorkflowRunRecord | null> {
    return this.items.find((w) => w.taskId === taskId) ?? null;
  }
  async update(id: string, patch: Partial<WorkflowRunRecord>): Promise<void> {
    const w = this.items.find((i) => i.id === id);
    if (w) Object.assign(w, patch);
  }
}

export class InMemoryAgentRunRepository implements AgentRunRepository {
  private items: AgentRunRecord[] = [];
  async create(run: AgentRunRecord): Promise<AgentRunRecord> {
    this.items.push(run);
    return run;
  }
  async listByWorkflow(workflowId: string): Promise<AgentRunRecord[]> {
    return this.items.filter((r) => r.workflowId === workflowId);
  }
  async complete(id: string, outputSummary: string): Promise<void> {
    const r = this.items.find((i) => i.id === id);
    if (r) {
      r.status = 'completed';
      r.outputSummary = outputSummary;
      r.completedAt = new Date().toISOString();
    }
  }
  async fail(id: string, errorDetails: string): Promise<void> {
    const r = this.items.find((i) => i.id === id);
    if (r) {
      r.status = 'failed';
      r.errorDetails = errorDetails;
      r.completedAt = new Date().toISOString();
    }
  }
}

export class InMemoryAgentMessageRepository implements AgentMessageRepository {
  private items: AgentMessageRecord[] = [];
  private seenKeys = new Set<string>();

  async save(msg: AgentMessageRecord): Promise<{ saved: boolean; message: AgentMessageRecord }> {
    if (this.seenKeys.has(msg.idempotencyKey)) {
      return { saved: false, message: msg };
    }
    this.seenKeys.add(msg.idempotencyKey);
    this.items.push(msg);
    return { saved: true, message: msg };
  }
  async getById(id: string): Promise<AgentMessageRecord | null> {
    const found = this.items.find((m) => m.id === id);
    return found ? { ...found, payload: { ...found.payload } } : null;
  }
  async listByTask(taskId: string): Promise<AgentMessageRecord[]> {
    return this.items.filter((m) => m.taskId === taskId);
  }
  async markDelivered(id: string): Promise<void> {
    const m = this.items.find((i) => i.id === id);
    if (m) {
      m.status = 'delivered';
      m.deliveredAt = new Date().toISOString();
    }
  }
}

export class InMemoryDecisionRepository implements DecisionRepository {
  private items: DecisionRecord[] = [];
  async save(decision: DecisionRecord): Promise<DecisionRecord> {
    this.items.push(decision);
    return decision;
  }
  async listByTask(taskId: string): Promise<DecisionRecord[]> {
    return this.items.filter((d) => d.taskId === taskId);
  }
}
