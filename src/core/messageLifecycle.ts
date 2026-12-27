import type { AgentId } from './types';

export type LifecycleMessageState =
  | 'queued'
  | 'dispatched'
  | 'acknowledged'
  | 'failed'
  | 'expired'
  | 'dead_lettered';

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
  readonly lastError?: string;
  readonly updatedAt: string;
}

export interface MessageLifecycleStore {
  upsert(record: LifecycleMessageRecord): Promise<void>;
  get(messageId: string): Promise<LifecycleMessageRecord | null>;
  listRecoverable(nowMs: number): Promise<readonly LifecycleMessageRecord[]>;
  listDeadLetters(): Promise<readonly LifecycleMessageRecord[]>;
  claimExecution(idempotencyKey: string, agentId: AgentId): Promise<boolean>;
}

export class InMemoryMessageLifecycleStore implements MessageLifecycleStore {
  private readonly records = new Map<string, LifecycleMessageRecord>();
  private readonly executedClaims = new Set<string>();

  async upsert(record: LifecycleMessageRecord): Promise<void> {
    this.records.set(record.messageId, Object.freeze({ ...record }));
  }

  async get(messageId: string): Promise<LifecycleMessageRecord | null> {
    return this.records.get(messageId) ?? null;
  }

  async listRecoverable(nowMs: number): Promise<readonly LifecycleMessageRecord[]> {
    return Array.from(this.records.values()).filter(
      (r) => (r.state === 'queued' || r.state === 'dispatched') && r.nextAttemptAtMs <= nowMs
    );
  }

  async listDeadLetters(): Promise<readonly LifecycleMessageRecord[]> {
    return Array.from(this.records.values()).filter((r) => r.state === 'dead_lettered');
  }

  async claimExecution(idempotencyKey: string, agentId: AgentId): Promise<boolean> {
    const claimKey = `${agentId}:${idempotencyKey}`;
    if (this.executedClaims.has(claimKey)) return false;
    this.executedClaims.add(claimKey);
    return true;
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
    const updated: LifecycleMessageRecord = {
      ...existing,
      state: 'acknowledged',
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
    if (nowMs > existing.deadlineAtMs) {
      const expired: LifecycleMessageRecord = {
        ...existing,
        state: 'expired',
        lastError: error,
        updatedAt: new Date(nowMs).toISOString(),
      };
      await this.store.upsert(expired);
      return expired;
    }

    if (existing.attempts >= existing.maxRetries) {
      const dead: LifecycleMessageRecord = {
        ...existing,
        state: 'dead_lettered',
        lastError: error,
        updatedAt: new Date(nowMs).toISOString(),
      };
      await this.store.upsert(dead);
      return dead;
    }

    const delay = computeBackoffDelayMs(existing.attempts, this.baseBackoffMs, this.maxBackoffMs);
    const retryable: LifecycleMessageRecord = {
      ...existing,
      state: 'queued',
      nextAttemptAtMs: nowMs + delay,
      lastError: error,
      updatedAt: new Date(nowMs).toISOString(),
    };
    await this.store.upsert(retryable);
    return retryable;
  }

  async recoverPending(nowMs = Date.now()): Promise<{
    ready: readonly LifecycleMessageRecord[];
    expired: readonly LifecycleMessageRecord[];
  }> {
    const candidates = await this.store.listRecoverable(nowMs);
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

  async executeIdempotently<T>(
    idempotencyKey: string,
    agentId: AgentId,
    fn: () => Promise<T>
  ): Promise<{ executed: boolean; result?: T }> {
    const claimed = await this.store.claimExecution(idempotencyKey, agentId);
    if (!claimed) {
      return { executed: false };
    }
    const result = await fn();
    return { executed: true, result };
  }

  private async requireRecord(messageId: string): Promise<LifecycleMessageRecord> {
    const rec = await this.store.get(messageId);
    if (!rec) throw new Error(`Unknown lifecycle messageId: '${messageId}'.`);
    return rec;
  }
}
