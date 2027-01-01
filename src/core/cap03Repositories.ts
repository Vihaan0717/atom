import type { AgentId } from './types';
import { normalizeLegacyAgentId } from './agentRegistry';

export type ExecutionTerminalOrActiveStatus =
  | 'running'
  | 'completed'
  | 'failed'
  | 'blocked_policy'
  | 'awaiting_approval'
  | 'budget_exhausted'
  | 'cancelled'
  | 'max_steps_reached';

export type ToolCallStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'claimed'
  | 'executing'
  | 'completed'
  | 'failed'
  | 'denied'
  | 'outcome_unknown'
  | 'cancelled';

export interface ToolExecutionRecord {
  id: string;
  taskId: string;
  agentId: AgentId;
  objective: string;
  status: ExecutionTerminalOrActiveStatus;
  turnCount: number;
  toolCallCount: number;
  tokensUsed: number;
  finalOutput?: string | null;
  errorDetails?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ToolCallRecord {
  id: string;
  executionId: string;
  turnNumber: number;
  callId: string;
  toolId: string;
  argsHash: string;
  idempotencyKey: string;
  policyDecision: 'ALLOW' | 'DENY' | 'AWAITING_APPROVAL';
  policyReason: string;
  status: ToolCallStatus;
  retryCount: number;
  observationSummary?: string | null;
  durationMs: number;
  createdAt: string;
  completedAt?: string | null;
  claimOwner?: string | null;
  claimedAt?: string | null;
  leaseExpiresAt?: string | null;
  executionStartedAt?: string | null;
}

export interface ToolApprovalRecord {
  id: string;
  executionId: string;
  toolCallId: string;
  toolId: string;
  agentId: AgentId;
  argsJson: string;
  status: 'pending' | 'approved' | 'denied';
  decidedBy?: string | null;
  decidedAt?: string | null;
  reason?: string | null;
  createdAt: string;
}

export interface ToolExecutionRepository {
  createExecution(exec: ToolExecutionRecord): Promise<ToolExecutionRecord>;
  getExecution(id: string): Promise<ToolExecutionRecord | null>;
  updateExecution(id: string, patch: Partial<ToolExecutionRecord>): Promise<ToolExecutionRecord | null>;
  recordToolCall(call: ToolCallRecord): Promise<ToolCallRecord>;
  getToolCallByIdempotency(idempotencyKey: string): Promise<ToolCallRecord | null>;
  updateToolCall(id: string, patch: Partial<ToolCallRecord>): Promise<void>;
  listToolCalls(executionId: string): Promise<ToolCallRecord[]>;
  claimToolCallForExecution(id: string, ownerId?: string, leaseMs?: number): Promise<boolean>;
  markToolCallExecuting(id: string, ownerId: string): Promise<boolean>;
  renewToolCallLease(id: string, ownerId: string, leaseMs?: number): Promise<boolean>;
  completeToolCallIfOwner(
    id: string,
    ownerId: string,
    patch: { observationSummary: string; durationMs: number; retryCount: number },
  ): Promise<boolean>;
  failToolCallIfOwner(
    id: string,
    ownerId: string,
    patch: { observationSummary: string; durationMs: number; retryCount: number },
  ): Promise<boolean>;
  markOutcomeUnknownIfOwner(
    id: string,
    ownerId: string,
    observationSummary: string,
    durationMs?: number,
  ): Promise<boolean>;
  reconcileExpiredExecutingToolCall(id: string, nowIso?: string): Promise<boolean>;
  createApproval(approval: ToolApprovalRecord): Promise<ToolApprovalRecord>;
  getApproval(id: string): Promise<ToolApprovalRecord | null>;
  listPendingApprovals(): Promise<ToolApprovalRecord[]>;
  decideApproval(
    id: string,
    decision: 'approved' | 'denied',
    decidedBy: string,
    reason?: string,
  ): Promise<ToolApprovalRecord | null>;
}

export class D1ToolExecutionRepository implements ToolExecutionRepository {
  constructor(private readonly db: D1Database) {}

  async createExecution(exec: ToolExecutionRecord): Promise<ToolExecutionRecord> {
    await this.db
      .prepare(
        `INSERT INTO tool_executions (
          id, task_id, agent_id, objective, status, turn_count, tool_call_count, tokens_used,
          final_output, error_details, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        exec.id,
        exec.taskId,
        exec.agentId,
        exec.objective,
        exec.status,
        exec.turnCount,
        exec.toolCallCount,
        exec.tokensUsed ?? 0,
        exec.finalOutput ?? null,
        exec.errorDetails ?? null,
        exec.createdAt,
        exec.updatedAt,
      )
      .run();
    return exec;
  }

  async getExecution(id: string): Promise<ToolExecutionRecord | null> {
    const r = await this.db
      .prepare(`SELECT * FROM tool_executions WHERE id = ?`)
      .bind(id)
      .first<Record<string, unknown>>();
    if (!r) return null;
    return {
      id: String(r.id),
      taskId: String(r.task_id),
      agentId: normalizeLegacyAgentId(r.agent_id),
      objective: String(r.objective),
      status: r.status as ExecutionTerminalOrActiveStatus,
      turnCount: Number(r.turn_count ?? 0),
      toolCallCount: Number(r.tool_call_count ?? 0),
      tokensUsed: Number(r.tokens_used ?? 0),
      finalOutput: r.final_output ? String(r.final_output) : null,
      errorDetails: r.error_details ? String(r.error_details) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async updateExecution(id: string, patch: Partial<ToolExecutionRecord>): Promise<ToolExecutionRecord | null> {
    const cur = await this.getExecution(id);
    if (!cur) return null;
    const updatedAt = new Date().toISOString();
    await this.db
      .prepare(
        `UPDATE tool_executions
         SET status = ?, turn_count = ?, tool_call_count = ?, tokens_used = ?,
             final_output = ?, error_details = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(
        patch.status ?? cur.status,
        patch.turnCount ?? cur.turnCount,
        patch.toolCallCount ?? cur.toolCallCount,
        patch.tokensUsed ?? cur.tokensUsed,
        patch.finalOutput !== undefined ? patch.finalOutput : cur.finalOutput ?? null,
        patch.errorDetails !== undefined ? patch.errorDetails : cur.errorDetails ?? null,
        updatedAt,
        id,
      )
      .run();
    return this.getExecution(id);
  }

  async recordToolCall(call: ToolCallRecord): Promise<ToolCallRecord> {
    const res = await this.db
      .prepare(
        `INSERT INTO tool_calls (
          id, execution_id, turn_number, call_id, tool_id, args_hash, idempotency_key,
          policy_decision, policy_reason, status, retry_count, observation_summary,
          duration_ms, created_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(idempotency_key) DO NOTHING`,
      )
      .bind(
        call.id,
        call.executionId,
        call.turnNumber,
        call.callId,
        call.toolId,
        call.argsHash,
        call.idempotencyKey,
        call.policyDecision,
        call.policyReason,
        call.status,
        call.retryCount,
        call.observationSummary ?? null,
        call.durationMs,
        call.createdAt,
        call.completedAt ?? null,
      )
      .run();

    if ((res.meta?.changes ?? 0) === 0) {
      const existing = await this.getToolCallByIdempotency(call.idempotencyKey);
      if (existing?.status === 'outcome_unknown') {
        throw new Error(
          `OUTCOME_UNKNOWN_LOCKED: Tool call '${call.idempotencyKey}' has outcome_unknown and cannot be re-executed without explicit reconciliation.`,
        );
      }
      if (existing?.status === 'pending') {
        throw new Error(
          `TOOL_CALL_IN_FLIGHT: Tool call '${call.idempotencyKey}' is already pending execution.`,
        );
      }
      if (existing) return existing;
    }

    return { ...call };
  }

  async getToolCallByIdempotency(idempotencyKey: string): Promise<ToolCallRecord | null> {
    const r = await this.db
      .prepare(`SELECT * FROM tool_calls WHERE idempotency_key = ?`)
      .bind(idempotencyKey)
      .first<Record<string, unknown>>();
    return r ? rowToToolCall(r) : null;
  }

  async updateToolCall(id: string, patch: Partial<ToolCallRecord>): Promise<void> {
    const r = await this.db
      .prepare(`SELECT * FROM tool_calls WHERE id = ?`)
      .bind(id)
      .first<Record<string, unknown>>();
    if (!r) return;
    const cur = rowToToolCall(r);
    await this.db
      .prepare(
        `UPDATE tool_calls
         SET status = ?, retry_count = ?, observation_summary = ?, duration_ms = ?, completed_at = ?
         WHERE id = ?`,
      )
      .bind(
        patch.status ?? cur.status,
        patch.retryCount ?? cur.retryCount,
        patch.observationSummary !== undefined ? patch.observationSummary : cur.observationSummary ?? null,
        patch.durationMs ?? cur.durationMs,
        patch.completedAt !== undefined ? patch.completedAt : cur.completedAt ?? null,
        id,
      )
      .run();
  }

  async listToolCalls(executionId: string): Promise<ToolCallRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM tool_calls WHERE execution_id = ? ORDER BY turn_number ASC, created_at ASC`)
      .bind(executionId)
      .all<Record<string, unknown>>();
    return (results ?? []).map(rowToToolCall);
  }

  async claimToolCallForExecution(id: string, ownerId = 'worker', leaseMs = 60_000): Promise<boolean> {
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + leaseMs).toISOString();
    const res = await this.db
      .prepare(
        `UPDATE tool_calls
         SET status = 'claimed', claim_owner = ?, claimed_at = ?, lease_expires_at = ?
         WHERE id = ? AND (status = 'awaiting_approval' OR (status = 'claimed' AND lease_expires_at <= ?))`,
      )
      .bind(ownerId, nowIso, expiresAt, id, nowIso)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async markToolCallExecuting(id: string, ownerId: string): Promise<boolean> {
    const nowIso = new Date().toISOString();
    const res = await this.db
      .prepare(
        `UPDATE tool_calls
         SET status = 'executing', execution_started_at = ?
         WHERE id = ? AND claim_owner = ? AND status = 'claimed' AND lease_expires_at > ?`,
      )
      .bind(nowIso, id, ownerId, nowIso)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async renewToolCallLease(id: string, ownerId: string, leaseMs = 60_000): Promise<boolean> {
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(Date.now() + leaseMs).toISOString();
    const res = await this.db
      .prepare(
        `UPDATE tool_calls
         SET lease_expires_at = ?
         WHERE id = ? AND claim_owner = ? AND status IN ('claimed', 'executing') AND lease_expires_at > ?`,
      )
      .bind(expiresAt, id, ownerId, nowIso)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async completeToolCallIfOwner(
    id: string,
    ownerId: string,
    patch: { observationSummary: string; durationMs: number; retryCount: number },
  ): Promise<boolean> {
    const nowIso = new Date().toISOString();
    const res = await this.db
      .prepare(
        `UPDATE tool_calls
         SET status = 'completed', observation_summary = ?, duration_ms = ?, retry_count = ?, completed_at = ?
         WHERE id = ? AND claim_owner = ? AND status IN ('claimed', 'executing') AND lease_expires_at > ?`,
      )
      .bind(patch.observationSummary, patch.durationMs, patch.retryCount, nowIso, id, ownerId, nowIso)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async failToolCallIfOwner(
    id: string,
    ownerId: string,
    patch: { observationSummary: string; durationMs: number; retryCount: number },
  ): Promise<boolean> {
    const nowIso = new Date().toISOString();
    const res = await this.db
      .prepare(
        `UPDATE tool_calls
         SET status = 'failed', observation_summary = ?, duration_ms = ?, retry_count = ?, completed_at = ?
         WHERE id = ? AND claim_owner = ? AND status IN ('claimed', 'executing') AND lease_expires_at > ?`,
      )
      .bind(patch.observationSummary, patch.durationMs, patch.retryCount, nowIso, id, ownerId, nowIso)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async markOutcomeUnknownIfOwner(
    id: string,
    ownerId: string,
    observationSummary: string,
    durationMs = 0,
  ): Promise<boolean> {
    const nowIso = new Date().toISOString();
    const res = await this.db
      .prepare(
        `UPDATE tool_calls
         SET status = 'outcome_unknown', observation_summary = ?, duration_ms = ?, completed_at = ?
         WHERE id = ? AND claim_owner = ? AND status IN ('claimed', 'executing') AND lease_expires_at > ?`,
      )
      .bind(observationSummary, durationMs, nowIso, id, ownerId, nowIso)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async reconcileExpiredExecutingToolCall(id: string, nowIso = new Date().toISOString()): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE tool_calls
         SET status = 'outcome_unknown',
             observation_summary = 'Execution lease expired while executing; marked outcome_unknown.',
             completed_at = ?
         WHERE id = ? AND status = 'executing' AND (lease_expires_at IS NULL OR lease_expires_at <= ?)`,
      )
      .bind(nowIso, id, nowIso)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async createApproval(approval: ToolApprovalRecord): Promise<ToolApprovalRecord> {
    await this.db
      .prepare(
        `INSERT INTO tool_approvals (
          id, execution_id, tool_call_id, tool_id, agent_id, args_json, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        approval.id,
        approval.executionId,
        approval.toolCallId,
        approval.toolId,
        approval.agentId,
        approval.argsJson,
        approval.status,
        approval.createdAt,
      )
      .run();
    return approval;
  }

  async getApproval(id: string): Promise<ToolApprovalRecord | null> {
    const r = await this.db
      .prepare(`SELECT * FROM tool_approvals WHERE id = ?`)
      .bind(id)
      .first<Record<string, unknown>>();
    return r ? rowToApproval(r) : null;
  }

  async listPendingApprovals(): Promise<ToolApprovalRecord[]> {
    const { results } = await this.db
      .prepare(`SELECT * FROM tool_approvals WHERE status = 'pending' ORDER BY created_at DESC LIMIT 50`)
      .all<Record<string, unknown>>();
    return (results ?? []).map(rowToApproval);
  }

  async decideApproval(
    id: string,
    decision: 'approved' | 'denied',
    decidedBy: string,
    reason?: string,
  ): Promise<ToolApprovalRecord | null> {
    const now = new Date().toISOString();
    const res = await this.db
      .prepare(`UPDATE tool_approvals SET status = ?, decided_by = ?, decided_at = ?, reason = ? WHERE id = ? AND status = 'pending'`)
      .bind(decision, decidedBy, now, reason ?? null, id)
      .run();
    if ((res.meta?.changes ?? 0) === 0) {
      throw new Error(`Approval '${id}' already decided or not pending.`);
    }
    return this.getApproval(id);
  }
}

function rowToToolCall(r: Record<string, unknown>): ToolCallRecord {
  return {
    id: String(r.id),
    executionId: String(r.execution_id),
    turnNumber: Number(r.turn_number),
    callId: String(r.call_id),
    toolId: String(r.tool_id),
    argsHash: String(r.args_hash),
    idempotencyKey: String(r.idempotency_key),
    policyDecision: r.policy_decision as ToolCallRecord['policyDecision'],
    policyReason: String(r.policy_reason),
    status: r.status as ToolCallStatus,
    retryCount: Number(r.retry_count ?? 0),
    observationSummary: r.observation_summary ? String(r.observation_summary) : null,
    durationMs: Number(r.duration_ms ?? 0),
    createdAt: String(r.created_at),
    completedAt: r.completed_at ? String(r.completed_at) : null,
    claimOwner: r.claim_owner ? String(r.claim_owner) : null,
    claimedAt: r.claimed_at ? String(r.claimed_at) : null,
    leaseExpiresAt: r.lease_expires_at ? String(r.lease_expires_at) : null,
    executionStartedAt: r.execution_started_at ? String(r.execution_started_at) : null,
  };
}

function rowToApproval(r: Record<string, unknown>): ToolApprovalRecord {
  return {
    id: String(r.id),
    executionId: String(r.execution_id),
    toolCallId: String(r.tool_call_id),
    toolId: String(r.tool_id),
    agentId: normalizeLegacyAgentId(r.agent_id),
    argsJson: String(r.args_json),
    status: r.status as ToolApprovalRecord['status'],
    decidedBy: r.decided_by ? String(r.decided_by) : null,
    decidedAt: r.decided_at ? String(r.decided_at) : null,
    reason: r.reason ? String(r.reason) : null,
    createdAt: String(r.created_at),
  };
}

export class InMemoryToolExecutionRepository implements ToolExecutionRepository {
  private execs = new Map<string, ToolExecutionRecord>();
  private calls = new Map<string, ToolCallRecord>();
  private approvals = new Map<string, ToolApprovalRecord>();

  async createExecution(exec: ToolExecutionRecord): Promise<ToolExecutionRecord> {
    this.execs.set(exec.id, { ...exec });
    return { ...exec };
  }
  async getExecution(id: string): Promise<ToolExecutionRecord | null> {
    const e = this.execs.get(id);
    return e ? { ...e } : null;
  }
  async updateExecution(id: string, patch: Partial<ToolExecutionRecord>): Promise<ToolExecutionRecord | null> {
    const cur = this.execs.get(id);
    if (!cur) return null;
    const next = { ...cur, ...patch, updatedAt: new Date().toISOString() };
    this.execs.set(id, next);
    return { ...next };
  }
  async recordToolCall(call: ToolCallRecord): Promise<ToolCallRecord> {
    for (const c of this.calls.values()) {
      if (c.idempotencyKey === call.idempotencyKey) {
        if (c.status === 'outcome_unknown') {
          throw new Error(
            `OUTCOME_UNKNOWN_LOCKED: Tool call '${call.idempotencyKey}' has outcome_unknown and cannot be re-executed without explicit reconciliation.`,
          );
        }
        if (c.status === 'pending') {
          throw new Error(
            `TOOL_CALL_IN_FLIGHT: Tool call '${call.idempotencyKey}' is already pending execution.`,
          );
        }
        return { ...c };
      }
    }
    this.calls.set(call.id, { ...call });
    return { ...call };
  }
  async getToolCallByIdempotency(idempotencyKey: string): Promise<ToolCallRecord | null> {
    for (const c of this.calls.values()) {
      if (c.idempotencyKey === idempotencyKey) return { ...c };
    }
    return null;
  }
  async updateToolCall(id: string, patch: Partial<ToolCallRecord>): Promise<void> {
    const cur = this.calls.get(id);
    if (cur) this.calls.set(id, { ...cur, ...patch });
  }
  async listToolCalls(executionId: string): Promise<ToolCallRecord[]> {
    return Array.from(this.calls.values()).filter((c) => c.executionId === executionId);
  }
  async claimToolCallForExecution(id: string, ownerId = 'worker', leaseMs = 60_000): Promise<boolean> {
    const cur = this.calls.get(id);
    if (!cur) return false;
    const nowIso = new Date().toISOString();
    const canClaim =
      cur.status === 'awaiting_approval' ||
      (cur.status === 'claimed' && !!cur.leaseExpiresAt && cur.leaseExpiresAt <= nowIso);
    if (!canClaim) return false;
    const expiresAt = new Date(Date.now() + leaseMs).toISOString();
    this.calls.set(id, {
      ...cur,
      status: 'claimed',
      claimOwner: ownerId,
      claimedAt: nowIso,
      leaseExpiresAt: expiresAt,
    });
    return true;
  }
  async markToolCallExecuting(id: string, ownerId: string): Promise<boolean> {
    const cur = this.calls.get(id);
    const nowIso = new Date().toISOString();
    if (!cur || cur.status !== 'claimed' || cur.claimOwner !== ownerId || !cur.leaseExpiresAt || cur.leaseExpiresAt <= nowIso) {
      return false;
    }
    this.calls.set(id, {
      ...cur,
      status: 'executing',
      executionStartedAt: nowIso,
    });
    return true;
  }
  async renewToolCallLease(id: string, ownerId: string, leaseMs = 60_000): Promise<boolean> {
    const cur = this.calls.get(id);
    const nowIso = new Date().toISOString();
    if (
      !cur ||
      cur.claimOwner !== ownerId ||
      (cur.status !== 'claimed' && cur.status !== 'executing') ||
      !cur.leaseExpiresAt ||
      cur.leaseExpiresAt <= nowIso
    ) {
      return false;
    }
    this.calls.set(id, { ...cur, leaseExpiresAt: new Date(Date.now() + leaseMs).toISOString() });
    return true;
  }
  async completeToolCallIfOwner(
    id: string,
    ownerId: string,
    patch: { observationSummary: string; durationMs: number; retryCount: number },
  ): Promise<boolean> {
    const cur = this.calls.get(id);
    const nowIso = new Date().toISOString();
    if (
      !cur ||
      cur.claimOwner !== ownerId ||
      (cur.status !== 'claimed' && cur.status !== 'executing') ||
      !cur.leaseExpiresAt ||
      cur.leaseExpiresAt <= nowIso
    ) {
      return false;
    }
    this.calls.set(id, {
      ...cur,
      status: 'completed',
      observationSummary: patch.observationSummary,
      durationMs: patch.durationMs,
      retryCount: patch.retryCount,
      completedAt: nowIso,
    });
    return true;
  }
  async failToolCallIfOwner(
    id: string,
    ownerId: string,
    patch: { observationSummary: string; durationMs: number; retryCount: number },
  ): Promise<boolean> {
    const cur = this.calls.get(id);
    const nowIso = new Date().toISOString();
    if (
      !cur ||
      cur.claimOwner !== ownerId ||
      (cur.status !== 'claimed' && cur.status !== 'executing') ||
      !cur.leaseExpiresAt ||
      cur.leaseExpiresAt <= nowIso
    ) {
      return false;
    }
    this.calls.set(id, {
      ...cur,
      status: 'failed',
      observationSummary: patch.observationSummary,
      durationMs: patch.durationMs,
      retryCount: patch.retryCount,
      completedAt: nowIso,
    });
    return true;
  }
  async markOutcomeUnknownIfOwner(
    id: string,
    ownerId: string,
    observationSummary: string,
    durationMs = 0,
  ): Promise<boolean> {
    const cur = this.calls.get(id);
    const nowIso = new Date().toISOString();
    if (
      !cur ||
      cur.claimOwner !== ownerId ||
      (cur.status !== 'claimed' && cur.status !== 'executing') ||
      !cur.leaseExpiresAt ||
      cur.leaseExpiresAt <= nowIso
    ) {
      return false;
    }
    this.calls.set(id, {
      ...cur,
      status: 'outcome_unknown',
      observationSummary,
      durationMs,
      completedAt: nowIso,
    });
    return true;
  }
  async reconcileExpiredExecutingToolCall(id: string, nowIso = new Date().toISOString()): Promise<boolean> {
    const cur = this.calls.get(id);
    if (!cur || cur.status !== 'executing') return false;
    if (cur.leaseExpiresAt && cur.leaseExpiresAt > nowIso) return false;
    this.calls.set(id, {
      ...cur,
      status: 'outcome_unknown',
      observationSummary: 'Execution lease expired while executing; marked outcome_unknown.',
      completedAt: nowIso,
    });
    return true;
  }
  async createApproval(approval: ToolApprovalRecord): Promise<ToolApprovalRecord> {
    this.approvals.set(approval.id, { ...approval });
    return { ...approval };
  }
  async getApproval(id: string): Promise<ToolApprovalRecord | null> {
    const a = this.approvals.get(id);
    return a ? { ...a } : null;
  }
  async listPendingApprovals(): Promise<ToolApprovalRecord[]> {
    return Array.from(this.approvals.values()).filter((a) => a.status === 'pending');
  }
  async decideApproval(
    id: string,
    decision: 'approved' | 'denied',
    decidedBy: string,
    reason?: string,
  ): Promise<ToolApprovalRecord | null> {
    const cur = this.approvals.get(id);
    if (!cur) throw new Error('Approval record not found.');
    if (cur.status !== 'pending') {
      throw new Error(`Approval '${id}' already decided (${cur.status}).`);
    }
    const next: ToolApprovalRecord = {
      ...cur,
      status: decision,
      decidedBy,
      decidedAt: new Date().toISOString(),
      reason: reason ?? null,
    };
    this.approvals.set(id, next);
    return { ...next };
  }
}

import type { TaskLifecycleRecord, TaskLifecycleState } from './agentRuntimeCoordinator';

export class D1TaskLifecycleRepository {
  constructor(private readonly db: D1Database) {}

  async saveRecord(record: TaskLifecycleRecord): Promise<void> {
    // Map to tasks table in D1 cleanly (assigned_agent column)
    await this.db
      .prepare(
        `INSERT OR REPLACE INTO tasks (id, title, description, assigned_agent, status, priority, requested_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'normal', 'owner', ?, ?)`,
      )
      .bind(
        record.taskId,
        record.objective.slice(0, 80),
        JSON.stringify({
          objective: record.objective,
          preconditions: record.preconditions,
          constraints: record.constraints,
          acceptanceCriteria: record.acceptanceCriteria,
          checkpointData: record.checkpointData,
          executionId: record.executionId,
          retrievalRunId: record.retrievalRunId,
          retryCount: record.retryCount,
          maxRetries: record.maxRetries,
          finalOutput: record.finalOutput,
          errorDetails: record.errorDetails,
          lifecycleState: record.state,
        }),
        record.agentId,
        record.state.toLowerCase(),
        record.createdAt,
        record.updatedAt,
      )
      .run();
  }

  async getRecord(taskId: string): Promise<TaskLifecycleRecord | null> {
    const row = await this.db
      .prepare(`SELECT * FROM tasks WHERE id = ? LIMIT 1`)
      .bind(taskId)
      .first<Record<string, unknown>>();
    if (!row) return null;
    let meta: Record<string, unknown> = {};
    try {
      meta = JSON.parse(String(row.description));
    } catch {
      meta = { objective: String(row.description) };
    }
    return {
      taskId: String(row.id),
      state: ((meta.lifecycleState as TaskLifecycleState) ?? (String(row.status).toUpperCase() as TaskLifecycleState)),
      agentId: normalizeLegacyAgentId(row.assigned_agent),
      objective: (meta.objective as string) ?? String(row.title),
      preconditions: (meta.preconditions as string[]) ?? [],
      constraints: (meta.constraints as string[]) ?? [],
      acceptanceCriteria: (meta.acceptanceCriteria as string[]) ?? [],
      checkpointData: meta.checkpointData as Record<string, unknown> | undefined,
      executionId: meta.executionId as string | undefined,
      retrievalRunId: meta.retrievalRunId as string | undefined,
      retryCount: Number(meta.retryCount ?? 0),
      maxRetries: Number(meta.maxRetries ?? 2),
      finalOutput: meta.finalOutput as string | undefined,
      errorDetails: meta.errorDetails as string | undefined,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async updateState(
    taskId: string,
    state: TaskLifecycleState,
    details?: Partial<TaskLifecycleRecord>,
  ): Promise<TaskLifecycleRecord | null> {
    const cur = await this.getRecord(taskId);
    if (!cur) return null;
    const merged: TaskLifecycleRecord = {
      ...cur,
      ...details,
      state,
      updatedAt: new Date().toISOString(),
    };
    await this.saveRecord(merged);
    return merged;
  }

  async listActive(): Promise<TaskLifecycleRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM tasks WHERE status NOT IN ('completed', 'failed', 'cancelled')`)
      .all<Record<string, unknown>>();
    const list: TaskLifecycleRecord[] = [];
    for (const r of res.results ?? []) {
      const rec = await this.getRecord(String(r.id));
      if (rec) list.push(rec);
    }
    return list;
  }
}
