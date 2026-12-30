import type { AgentId } from './types';

export type LifecycleMessageState =
  | 'queued'
  | 'dispatched'
  | 'acknowledged'
  | 'failed'
  | 'expired'
  | 'dead_lettered';

export type ExecutionClaimStatus = 'claimed' | 'completed' | 'failed';

export interface LifecycleMessageRecord {
  readonly messageId: string;
  readonly idempotencyKey: string;
  readonly senderAgent: AgentId;
  readonly receiverAgent: AgentId;
  readonly state: LifecycleMessageState;
  readonly attempts: number;
  readonly maxRetries: number;
  readonly nextAttemptAtMs: number;
  readonly deadlineAtMs: number;
  readonly leaseOwner?: string;
  readonly leaseExpiresAtMs?: number;
  readonly lastError?: string;
  readonly updatedAt: string;
}

export interface ExecutionClaimRecord {
  readonly claimKey: string;
  readonly idempotencyKey: string;
  readonly agentId: AgentId;
  readonly status: ExecutionClaimStatus;
  readonly leaseOwner: string;
  readonly leaseExpiresAtMs: number;
  readonly updatedAt: string;
}

export interface MessageLifecycleStore {
  upsert(record: LifecycleMessageRecord): Promise<void>;
  updateIfNotAcknowledged(record: LifecycleMessageRecord): Promise<boolean>;
  get(messageId: string): Promise<LifecycleMessageRecord | null>;
  claimRecoverable(
    workerId: string,
    nowMs: number,
    leaseDurationMs: number,
    limit?: number
  ): Promise<readonly LifecycleMessageRecord[]>;
  listDeadLetters(): Promise<readonly LifecycleMessageRecord[]>;
  claimExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number,
    leaseDurationMs: number
  ): Promise<boolean>;
  renewExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number,
    leaseDurationMs: number
  ): Promise<boolean>;
  completeExecution(idempotencyKey: string, agentId: AgentId, leaseOwner: string, nowMs: number): Promise<boolean>;
  failExecution(idempotencyKey: string, agentId: AgentId, leaseOwner: string, nowMs: number): Promise<void>;
  getExecutionClaim(idempotencyKey: string, agentId: AgentId): Promise<ExecutionClaimRecord | null>;
}

export class InMemoryMessageLifecycleStore implements MessageLifecycleStore {
  private readonly records = new Map<string, LifecycleMessageRecord>();
  private readonly claims = new Map<string, ExecutionClaimRecord>();

  async upsert(record: LifecycleMessageRecord): Promise<void> {
    this.records.set(record.messageId, Object.freeze({ ...record }));
  }

  async updateIfNotAcknowledged(record: LifecycleMessageRecord): Promise<boolean> {
    const existing = this.records.get(record.messageId);
    if (existing?.state === 'acknowledged') return false;
    this.records.set(record.messageId, Object.freeze({ ...record }));
    return true;
  }

  async get(messageId: string): Promise<LifecycleMessageRecord | null> {
    return this.records.get(messageId) ?? null;
  }

  async claimRecoverable(
    workerId: string,
    nowMs: number,
    leaseDurationMs: number,
    limit = 20
  ): Promise<readonly LifecycleMessageRecord[]> {
    const claimed: LifecycleMessageRecord[] = [];
    for (const r of this.records.values()) {
      if (claimed.length >= limit) break;
      const isRecoverableState = r.state === 'queued' || r.state === 'dispatched';
      const leaseExpired = r.leaseExpiresAtMs === undefined || r.leaseExpiresAtMs <= nowMs;
      if (isRecoverableState && r.nextAttemptAtMs <= nowMs && leaseExpired) {
        const updated: LifecycleMessageRecord = {
          ...r,
          leaseOwner: workerId,
          leaseExpiresAtMs: nowMs + leaseDurationMs,
          updatedAt: new Date(nowMs).toISOString(),
        };
        this.records.set(r.messageId, Object.freeze(updated));
        claimed.push(updated);
      }
    }
    return claimed;
  }

  async listDeadLetters(): Promise<readonly LifecycleMessageRecord[]> {
    return Array.from(this.records.values()).filter((r) => r.state === 'dead_lettered');
  }

  async claimExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number,
    leaseDurationMs: number
  ): Promise<boolean> {
    const claimKey = `${agentId}:${idempotencyKey}`;
    const existing = this.claims.get(claimKey);
    if (existing) {
      if (existing.status === 'completed') return false;
      if (existing.status === 'claimed' && existing.leaseExpiresAtMs > nowMs) return false;
    }
    this.claims.set(claimKey, {
      claimKey,
      idempotencyKey,
      agentId,
      status: 'claimed',
      leaseOwner,
      leaseExpiresAtMs: nowMs + leaseDurationMs,
      updatedAt: new Date(nowMs).toISOString(),
    });
    return true;
  }

  async renewExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number,
    leaseDurationMs: number
  ): Promise<boolean> {
    const claimKey = `${agentId}:${idempotencyKey}`;
    const existing = this.claims.get(claimKey);
    if (!existing || existing.status !== 'claimed' || existing.leaseOwner !== leaseOwner) {
      return false;
    }
    this.claims.set(claimKey, {
      ...existing,
      leaseExpiresAtMs: nowMs + leaseDurationMs,
      updatedAt: new Date(nowMs).toISOString(),
    });
    return true;
  }

  async completeExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number
  ): Promise<boolean> {
    const claimKey = `${agentId}:${idempotencyKey}`;
    const existing = this.claims.get(claimKey);
    if (existing && existing.status === 'claimed' && existing.leaseOwner === leaseOwner) {
      this.claims.set(claimKey, {
        ...existing,
        status: 'completed',
        updatedAt: new Date(nowMs).toISOString(),
      });
      return true;
    }
    return false;
  }

  async failExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number
  ): Promise<void> {
    const claimKey = `${agentId}:${idempotencyKey}`;
    const existing = this.claims.get(claimKey);
    if (existing && existing.leaseOwner === leaseOwner) {
      this.claims.set(claimKey, {
        ...existing,
        status: 'failed',
        updatedAt: new Date(nowMs).toISOString(),
      });
    }
  }

  async getExecutionClaim(idempotencyKey: string, agentId: AgentId): Promise<ExecutionClaimRecord | null> {
    return this.claims.get(`${agentId}:${idempotencyKey}`) ?? null;
  }
}

export class D1MessageLifecycleStore implements MessageLifecycleStore {
  constructor(private readonly db: D1Database) {}

  async upsert(record: LifecycleMessageRecord): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO message_lifecycle (
           message_id, idempotency_key, sender_agent, receiver_agent, state,
           attempts, max_retries, next_attempt_at_ms, deadline_at_ms,
           lease_owner, lease_expires_at_ms, last_error, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(message_id) DO UPDATE SET
           state = excluded.state,
           attempts = excluded.attempts,
           next_attempt_at_ms = excluded.next_attempt_at_ms,
           lease_owner = excluded.lease_owner,
           lease_expires_at_ms = excluded.lease_expires_at_ms,
           last_error = excluded.last_error,
           updated_at = excluded.updated_at`
      )
      .bind(
        record.messageId,
        record.idempotencyKey,
        record.senderAgent,
        record.receiverAgent,
        record.state,
        record.attempts,
        record.maxRetries,
        record.nextAttemptAtMs,
        record.deadlineAtMs,
        record.leaseOwner ?? null,
        record.leaseExpiresAtMs ?? null,
        record.lastError ?? null,
        record.updatedAt
      )
      .run();
  }

  async get(messageId: string): Promise<LifecycleMessageRecord | null> {
    const res = await this.db
      .prepare(`SELECT * FROM message_lifecycle WHERE message_id = ? LIMIT 1`)
      .bind(messageId)
      .all<Record<string, unknown>>();
    const row = res.results?.[0];
    return row ? this.mapRow(row) : null;
  }

  async updateIfNotAcknowledged(record: LifecycleMessageRecord): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE message_lifecycle
         SET state = ?, attempts = ?, next_attempt_at_ms = ?,
             lease_owner = ?, lease_expires_at_ms = ?, last_error = ?, updated_at = ?
         WHERE message_id = ? AND state != 'acknowledged'`
      )
      .bind(
        record.state,
        record.attempts,
        record.nextAttemptAtMs,
        record.leaseOwner ?? null,
        record.leaseExpiresAtMs ?? null,
        record.lastError ?? null,
        record.updatedAt,
        record.messageId
      )
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async claimRecoverable(
    workerId: string,
    nowMs: number,
    leaseDurationMs: number,
    limit = 20
  ): Promise<readonly LifecycleMessageRecord[]> {
    const res = await this.db
      .prepare(
        `SELECT * FROM message_lifecycle
         WHERE state IN ('queued', 'dispatched')
           AND next_attempt_at_ms <= ?
           AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms <= ?)
         ORDER BY next_attempt_at_ms ASC, message_id ASC
         LIMIT ?`
      )
      .bind(nowMs, nowMs, limit)
      .all<Record<string, unknown>>();

    const claimed: LifecycleMessageRecord[] = [];
    const newExpiry = nowMs + leaseDurationMs;
    const updatedAt = new Date(nowMs).toISOString();

    for (const row of res.results ?? []) {
      const msgId = String(row.message_id);
      const upd = await this.db
        .prepare(
          `UPDATE message_lifecycle
           SET lease_owner = ?, lease_expires_at_ms = ?, updated_at = ?
           WHERE message_id = ?
             AND state IN ('queued', 'dispatched')
             AND (lease_expires_at_ms IS NULL OR lease_expires_at_ms <= ?)`
        )
        .bind(workerId, newExpiry, updatedAt, msgId, nowMs)
        .run();
      if ((upd.meta?.changes ?? 0) === 1) {
        claimed.push({
          ...this.mapRow(row),
          leaseOwner: workerId,
          leaseExpiresAtMs: newExpiry,
          updatedAt,
        });
      }
    }
    return claimed;
  }

  async listDeadLetters(): Promise<readonly LifecycleMessageRecord[]> {
    const res = await this.db
      .prepare(`SELECT * FROM message_lifecycle WHERE state = 'dead_lettered'`)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => this.mapRow(r));
  }

  async claimExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number,
    leaseDurationMs: number
  ): Promise<boolean> {
    const claimKey = `${agentId}:${idempotencyKey}`;
    const expiry = nowMs + leaseDurationMs;
    const updatedAt = new Date(nowMs).toISOString();

    const ins = await this.db
      .prepare(
        `INSERT OR IGNORE INTO execution_claims (
           claim_key, idempotency_key, agent_id, status, lease_owner, lease_expires_at_ms, updated_at
         ) VALUES (?, ?, ?, 'claimed', ?, ?, ?)`
      )
      .bind(claimKey, idempotencyKey, agentId, leaseOwner, expiry, updatedAt)
      .run();

    if ((ins.meta?.changes ?? 0) === 1) return true;

    const upd = await this.db
      .prepare(
        `UPDATE execution_claims
         SET status = 'claimed', lease_owner = ?, lease_expires_at_ms = ?, updated_at = ?
         WHERE claim_key = ?
           AND (status = 'failed' OR (status = 'claimed' AND lease_expires_at_ms <= ?))`
      )
      .bind(leaseOwner, expiry, updatedAt, claimKey, nowMs)
      .run();

    return (upd.meta?.changes ?? 0) === 1;
  }

  async renewExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number,
    leaseDurationMs: number
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE execution_claims
         SET lease_expires_at_ms = ?, updated_at = ?
         WHERE claim_key = ? AND status = 'claimed' AND lease_owner = ?`
      )
      .bind(nowMs + leaseDurationMs, new Date(nowMs).toISOString(), `${agentId}:${idempotencyKey}`, leaseOwner)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async completeExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number
  ): Promise<boolean> {
    const res = await this.db
      .prepare(
        `UPDATE execution_claims
         SET status = 'completed', updated_at = ?
         WHERE claim_key = ? AND status = 'claimed' AND lease_owner = ?`
      )
      .bind(new Date(nowMs).toISOString(), `${agentId}:${idempotencyKey}`, leaseOwner)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async failExecution(
    idempotencyKey: string,
    agentId: AgentId,
    leaseOwner: string,
    nowMs: number
  ): Promise<void> {
    await this.db
      .prepare(
        `UPDATE execution_claims
         SET status = 'failed', updated_at = ?
         WHERE claim_key = ? AND lease_owner = ?`
      )
      .bind(new Date(nowMs).toISOString(), `${agentId}:${idempotencyKey}`, leaseOwner)
      .run();
  }

  async getExecutionClaim(idempotencyKey: string, agentId: AgentId): Promise<ExecutionClaimRecord | null> {
    const res = await this.db
      .prepare(`SELECT * FROM execution_claims WHERE claim_key = ? LIMIT 1`)
      .bind(`${agentId}:${idempotencyKey}`)
      .all<Record<string, unknown>>();
    const row = res.results?.[0];
    if (!row) return null;
    return {
      claimKey: String(row.claim_key),
      idempotencyKey: String(row.idempotency_key),
      agentId: String(row.agent_id) as AgentId,
      status: String(row.status) as ExecutionClaimStatus,
      leaseOwner: String(row.lease_owner),
      leaseExpiresAtMs: Number(row.lease_expires_at_ms),
      updatedAt: String(row.updated_at),
    };
  }

  private mapRow(row: Record<string, unknown>): LifecycleMessageRecord {
    return {
      messageId: String(row.message_id),
      idempotencyKey: String(row.idempotency_key),
      senderAgent: String(row.sender_agent) as AgentId,
      receiverAgent: String(row.receiver_agent) as AgentId,
      state: String(row.state) as LifecycleMessageState,
      attempts: Number(row.attempts),
      maxRetries: Number(row.max_retries),
      nextAttemptAtMs: Number(row.next_attempt_at_ms),
      deadlineAtMs: Number(row.deadline_at_ms),
      leaseOwner: row.lease_owner ? String(row.lease_owner) : undefined,
      leaseExpiresAtMs: row.lease_expires_at_ms != null ? Number(row.lease_expires_at_ms) : undefined,
      lastError: row.last_error ? String(row.last_error) : undefined,
      updatedAt: String(row.updated_at),
    };
  }
}

export function computeBackoffDelayMs(attempt: number, baseMs = 100, maxMs = 5_000): number {
  const exp = Math.max(0, attempt - 1);
  return Math.min(maxMs, baseMs * Math.pow(2, exp));
}

export class MessageLifecycleManager {
  constructor(
    private readonly store: MessageLifecycleStore,
    private readonly baseBackoffMs = 100,
    private readonly maxBackoffMs = 5_000
  ) {}

  async get(messageId: string): Promise<LifecycleMessageRecord | null> {
    return this.store.get(messageId);
  }

  async enqueue(params: {
    messageId: string;
    idempotencyKey: string;
    senderAgent: AgentId;
    receiverAgent: AgentId;
    deadlineAtMs: number;
    maxRetries?: number;
    nowMs?: number;
  }): Promise<LifecycleMessageRecord> {
    const nowMs = params.nowMs ?? Date.now();
    const record: LifecycleMessageRecord = {
      messageId: params.messageId,
      idempotencyKey: params.idempotencyKey,
      senderAgent: params.senderAgent,
      receiverAgent: params.receiverAgent,
      state: 'queued',
      attempts: 0,
      maxRetries: params.maxRetries ?? 3,
      nextAttemptAtMs: nowMs,
      deadlineAtMs: params.deadlineAtMs,
      updatedAt: new Date(nowMs).toISOString(),
    };
    await this.store.upsert(record);
    return record;
  }

  async markDispatched(messageId: string, nowMs = Date.now()): Promise<LifecycleMessageRecord> {
    const existing = await this.requireRecord(messageId);
    if (existing.state !== 'queued' && existing.state !== 'dispatched') {
      throw new Error(`Invalid lifecycle transition: '${existing.state}' -> 'dispatched'.`);
    }
    const updated: LifecycleMessageRecord = {
      ...existing,
      state: 'dispatched',
      attempts: existing.attempts + 1,
      updatedAt: new Date(nowMs).toISOString(),
    };
    await this.store.upsert(updated);
    return updated;
  }

  async markAcknowledged(messageId: string, nowMs = Date.now()): Promise<LifecycleMessageRecord> {
    const existing = await this.requireRecord(messageId);
    if (existing.state === 'expired' || existing.state === 'dead_lettered') {
      throw new Error(`Invalid lifecycle transition: '${existing.state}' -> 'acknowledged'.`);
    }
    const updated: LifecycleMessageRecord = {
      ...existing,
      state: 'acknowledged',
      updatedAt: new Date(nowMs).toISOString(),
    };
    await this.store.upsert(updated);
    return updated;
  }

  async redriveDeadLetter(messageId: string, nowMs = Date.now()): Promise<LifecycleMessageRecord> {
    const existing = await this.requireRecord(messageId);
    if (existing.state !== 'dead_lettered') {
      throw new Error(`Cannot redrive message in state '${existing.state}'.`);
    }
    const updated: LifecycleMessageRecord = {
      ...existing,
      state: 'queued',
      attempts: 0,
      nextAttemptAtMs: nowMs,
      leaseOwner: undefined,
      leaseExpiresAtMs: undefined,
      updatedAt: new Date(nowMs).toISOString(),
    };
    await this.store.upsert(updated);
    return updated;
  }

  async recordFailure(
    messageId: string,
    error: string,
    nowMs = Date.now()
  ): Promise<LifecycleMessageRecord> {
    const existing = await this.requireRecord(messageId);
    if (existing.state === 'acknowledged') {
      return existing;
    }
    if (nowMs > existing.deadlineAtMs) {
      const expired: LifecycleMessageRecord = {
        ...existing,
        state: 'expired',
        lastError: error,
        updatedAt: new Date(nowMs).toISOString(),
      };
      const updated = await this.store.updateIfNotAcknowledged(expired);
      return updated ? expired : (await this.requireRecord(messageId));
    }

    if (existing.attempts >= existing.maxRetries) {
      const dead: LifecycleMessageRecord = {
        ...existing,
        state: 'dead_lettered',
        lastError: error,
        updatedAt: new Date(nowMs).toISOString(),
      };
      const updated = await this.store.updateIfNotAcknowledged(dead);
      return updated ? dead : (await this.requireRecord(messageId));
    }

    const delay = computeBackoffDelayMs(existing.attempts, this.baseBackoffMs, this.maxBackoffMs);
    const retryable: LifecycleMessageRecord = {
      ...existing,
      state: 'queued',
      nextAttemptAtMs: nowMs + delay,
      lastError: error,
      updatedAt: new Date(nowMs).toISOString(),
    };
    const updated = await this.store.updateIfNotAcknowledged(retryable);
    return updated ? retryable : (await this.requireRecord(messageId));
  }

  async recoverPending(
    nowMs = Date.now(),
    workerId = `worker-${crypto.randomUUID()}`,
    leaseDurationMs = 30_000,
    limit = 20
  ): Promise<{
    ready: readonly LifecycleMessageRecord[];
    expired: readonly LifecycleMessageRecord[];
  }> {
    const candidates = await this.store.claimRecoverable(workerId, nowMs, leaseDurationMs, limit);
    const ready: LifecycleMessageRecord[] = [];
    const expired: LifecycleMessageRecord[] = [];

    for (const rec of candidates) {
      if (nowMs > rec.deadlineAtMs) {
        const exp: LifecycleMessageRecord = {
          ...rec,
          state: 'expired',
          lastError: 'Deadline expired during recovery.',
          updatedAt: new Date(nowMs).toISOString(),
        };
        await this.store.upsert(exp);
        expired.push(exp);
      } else {
        ready.push(rec);
      }
    }
    return { ready, expired };
  }

  async runRecoveryBatch(
    nowMs = Date.now(),
    workerId = `worker-${crypto.randomUUID()}`,
    limit = 20,
    onRedispatch?: (record: LifecycleMessageRecord) => Promise<void>
  ): Promise<{
    redispatched: number;
    reconciled: number;
    expired: number;
    failed: number;
  }> {
    const { ready, expired } = await this.recoverPending(nowMs, workerId, 30_000, limit);
    let redispatched = 0;
    let reconciled = 0;
    let failed = 0;

    for (const rec of ready) {
      try {
        const claimBefore = await this.store.getExecutionClaim(rec.idempotencyKey, rec.receiverAgent);
        if (onRedispatch) {
          await onRedispatch(rec);
        }
        const latest = await this.store.get(rec.messageId);
        if (latest?.state === 'queued') {
          await this.markDispatched(rec.messageId, nowMs);
        }
        if (claimBefore?.status === 'completed' && latest?.state === 'acknowledged') {
          reconciled += 1;
        } else {
          redispatched += 1;
        }
      } catch (err) {
        await this.recordFailure(rec.messageId, (err as Error).message, nowMs);
        failed += 1;
      }
    }

    return { redispatched, reconciled, expired: expired.length, failed };
  }

  /**
   * Lease-based idempotent execution guard:
   * - Prevents concurrent duplicate execution while a lease is active.
   * - Prevents re-execution after completion.
   * - Allows recovery/retry if a previous execution threw or its lease expired.
   * Note: External side effects inside `fn` must themselves be idempotent for end-to-end exactly-once semantics.
   */
  async executeIdempotently<T>(
    idempotencyKey: string,
    agentId: AgentId,
    fn: (signal: AbortSignal) => Promise<T>,
    options?: {
      leaseOwner?: string;
      nowMs?: number;
      leaseDurationMs?: number;
      heartbeatIntervalMs?: number;
      onLeaseLost?: (reason: string) => void;
    }
  ): Promise<{ executed: boolean; result?: T }> {
    const leaseOwner = options?.leaseOwner ?? `exec-${crypto.randomUUID()}`;
    const nowMs = options?.nowMs ?? Date.now();
    const leaseDurationMs = options?.leaseDurationMs ?? 30_000;
    const heartbeatIntervalMs = options?.heartbeatIntervalMs ?? Math.max(50, Math.floor(leaseDurationMs / 3));

    const claimed = await this.store.claimExecution(idempotencyKey, agentId, leaseOwner, nowMs, leaseDurationMs);
    if (!claimed) {
      return { executed: false };
    }

    const leaseAbort = new AbortController();
    let leaseLost = false;
    let leaseLossReason = '';
    const markLeaseLost = (reason: string) => {
      if (leaseLost) return;
      leaseLost = true;
      leaseLossReason = reason;
      leaseAbort.abort();
      options?.onLeaseLost?.(reason);
    };

    const timer = setInterval(() => {
      void this.store
        .renewExecution(idempotencyKey, agentId, leaseOwner, Date.now(), leaseDurationMs)
        .then((renewed) => {
          if (!renewed) markLeaseLost('Execution lease renewal rejected (taken over or expired).');
        })
        .catch((err) => {
          markLeaseLost(`Execution lease renewal error: ${(err as Error).message}`);
        });
    }, heartbeatIntervalMs);

    try {
      const result = await fn(leaseAbort.signal);
      if (leaseLost) {
        throw new Error(`LEASE_LOST: ${leaseLossReason}`);
      }
      const completed = await this.store.completeExecution(idempotencyKey, agentId, leaseOwner, Date.now());
      if (!completed) {
        throw new Error('LEASE_LOST: Failed final ownership check on completeExecution.');
      }
      return { executed: true, result };
    } catch (err) {
      if (!leaseLost) {
        await this.store.failExecution(idempotencyKey, agentId, leaseOwner, Date.now());
      }
      throw err;
    } finally {
      clearInterval(timer);
    }
  }

  private async requireRecord(messageId: string): Promise<LifecycleMessageRecord> {
    const rec = await this.store.get(messageId);
    if (!rec) throw new Error(`Unknown lifecycle messageId: '${messageId}'.`);
    return rec;
  }
}
