import { getAgentById, getAllAgents } from './agentRegistry';
import type { AgentCommunicationBus } from './agentBus';
import type { AgentMessageRecord, AgentMessageType } from './repositories';
import type { AgentDefinition, AgentId } from './types';

export const PROTOCOL_VERSION = '2.0' as const;

export interface AgentProtocolEnvelope {
  readonly protocolVersion: typeof PROTOCOL_VERSION;
  readonly messageId: string;
  readonly correlationId: string;
  readonly idempotencyKey: string;
  readonly taskId: string;
  readonly workflowId: string;
  readonly senderAgent: AgentId;
  readonly receiverAgent: AgentId;
  readonly messageType: AgentMessageType;
  readonly payload: Record<string, unknown>;
  readonly issuedAt: string;
  readonly deadlineAt: string;
  readonly signature: string;
}

export interface ProtocolAuditEntry {
  readonly auditId: string;
  readonly messageId: string;
  readonly correlationId: string;
  readonly senderAgent: AgentId;
  readonly receiverAgent: AgentId;
  readonly action: 'dispatched' | 'acknowledged' | 'rejected' | 'expired' | 'failed';
  readonly reason?: string;
  readonly timestamp: string;
}

export interface ProtocolAuditRepository {
  append(entry: ProtocolAuditEntry): Promise<void>;
  listByCorrelation(correlationId?: string): Promise<readonly ProtocolAuditEntry[]>;
  tryAcknowledge(messageId: string, receiverAgent: AgentId, acknowledgedAt: string): Promise<boolean>;
  hasAcknowledgedAudit(messageId: string): Promise<boolean>;
}

export class InMemoryProtocolAuditRepository implements ProtocolAuditRepository {
  private readonly entries: ProtocolAuditEntry[] = [];
  private readonly acknowledged = new Set<string>();

  async append(entry: ProtocolAuditEntry): Promise<void> {
    if (
      entry.action === 'acknowledged' &&
      this.entries.some((e) => e.messageId === entry.messageId && e.action === 'acknowledged')
    ) {
      return;
    }
    this.entries.push(Object.freeze({ ...entry }));
  }

  async listByCorrelation(correlationId?: string): Promise<readonly ProtocolAuditEntry[]> {
    const filtered = correlationId
      ? this.entries.filter((e) => e.correlationId === correlationId)
      : this.entries;
    return filtered.map((e) => Object.freeze({ ...e }));
  }

  async tryAcknowledge(messageId: string): Promise<boolean> {
    if (this.acknowledged.has(messageId)) return false;
    this.acknowledged.add(messageId);
    return true;
  }

  async hasAcknowledgedAudit(messageId: string): Promise<boolean> {
    return this.entries.some((e) => e.messageId === messageId && e.action === 'acknowledged');
  }
}

export class D1ProtocolAuditRepository implements ProtocolAuditRepository {
  constructor(private readonly db: D1Database) {}

  async append(entry: ProtocolAuditEntry): Promise<void> {
    const insertSql =
      entry.action === 'acknowledged'
        ? `INSERT OR IGNORE INTO protocol_audit_log (audit_id, message_id, correlation_id, sender_agent, receiver_agent, action, reason, timestamp)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        : `INSERT INTO protocol_audit_log (audit_id, message_id, correlation_id, sender_agent, receiver_agent, action, reason, timestamp)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
    await this.db
      .prepare(insertSql)
      .bind(
        entry.auditId,
        entry.messageId,
        entry.correlationId,
        entry.senderAgent,
        entry.receiverAgent,
        entry.action,
        entry.reason ?? null,
        entry.timestamp
      )
      .run();
  }

  async listByCorrelation(correlationId?: string): Promise<readonly ProtocolAuditEntry[]> {
    const stmt = correlationId
      ? this.db
          .prepare(
            `SELECT audit_id, message_id, correlation_id, sender_agent, receiver_agent, action, reason, timestamp
             FROM protocol_audit_log WHERE correlation_id = ? ORDER BY timestamp ASC`
          )
          .bind(correlationId)
      : this.db.prepare(
          `SELECT audit_id, message_id, correlation_id, sender_agent, receiver_agent, action, reason, timestamp
           FROM protocol_audit_log ORDER BY timestamp ASC`
        );
    const res = await stmt.all<Record<string, unknown>>();
    return (res.results ?? []).map((row) =>
      Object.freeze({
        auditId: String(row.audit_id),
        messageId: String(row.message_id),
        correlationId: String(row.correlation_id),
        senderAgent: String(row.sender_agent) as AgentId,
        receiverAgent: String(row.receiver_agent) as AgentId,
        action: String(row.action) as ProtocolAuditEntry['action'],
        reason: row.reason ? String(row.reason) : undefined,
        timestamp: String(row.timestamp),
      })
    );
  }

  async tryAcknowledge(messageId: string, receiverAgent: AgentId, acknowledgedAt: string): Promise<boolean> {
    const res = await this.db
      .prepare(
        `INSERT OR IGNORE INTO protocol_acknowledgements (message_id, receiver_agent, acknowledged_at)
         VALUES (?, ?, ?)`
      )
      .bind(messageId, receiverAgent, acknowledgedAt)
      .run();
    return (res.meta?.changes ?? 0) === 1;
  }

  async hasAcknowledgedAudit(messageId: string): Promise<boolean> {
    const res = await this.db
      .prepare(
        `SELECT audit_id FROM protocol_audit_log WHERE message_id = ? AND action = 'acknowledged' LIMIT 1`
      )
      .bind(messageId)
      .all<Record<string, unknown>>();
    return (res.results?.length ?? 0) > 0;
  }
}

export function resolveProtocolSecret(env: {
  AEGIS_ENV?: string;
  AGENT_PROTOCOL_SECRET?: string;
}): string {
  const secret = env.AGENT_PROTOCOL_SECRET?.trim();
  if (env.AEGIS_ENV === 'production') {
    if (!secret || secret.length < 32) {
      throw new Error('BLOCKED_CONFIGURATION: AGENT_PROTOCOL_SECRET (min 32 chars) is required in production.');
    }
    return secret;
  }
  return secret && secret.length >= 16 ? secret : 'aegis-dev-protocol-secret';
}

export function discoverAgentsByCapability(capability: string): readonly AgentDefinition[] {
  const normalized = capability.trim().toLowerCase();
  if (!normalized) return [];
  return getAllAgents().filter((agent) =>
    agent.capabilities.some((cap) => cap.toLowerCase() === normalized)
  );
}

export function canAgentAcceptDelegation(
  senderAgent: AgentId,
  receiverAgent: AgentId,
  requiredCapability?: string
): { allowed: boolean; reason?: string } {
  const sender = getAgentById(senderAgent);
  const receiver = getAgentById(receiverAgent);
  if (!sender) return { allowed: false, reason: `Unknown sender agent: '${senderAgent}'.` };
  if (!receiver) return { allowed: false, reason: `Unknown receiver agent: '${receiverAgent}'.` };
  if (senderAgent === receiverAgent) {
    return { allowed: false, reason: 'Self-delegation is not permitted.' };
  }

  if (
    sender.authorityTier !== 'executive' &&
    sender.authorityTier !== 'orchestrator' &&
    !sender.capabilities.includes('delegation')
  ) {
    return {
      allowed: false,
      reason: `Agent '${senderAgent}' lacks 'delegation' capability.`,
    };
  }

  if (
    sender.authorityTier === 'specialist' &&
    (receiver.authorityTier === 'executive' || receiver.authorityTier === 'orchestrator')
  ) {
    return {
      allowed: false,
      reason: `Specialist '${senderAgent}' cannot delegate upward to '${receiverAgent}' (${receiver.authorityTier}).`,
    };
  }

  if (requiredCapability) {
    const hasCap = receiver.capabilities.some(
      (c) => c.toLowerCase() === requiredCapability.trim().toLowerCase()
    );
    if (!hasCap) {
      return {
        allowed: false,
        reason: `Receiver '${receiverAgent}' lacks required capability '${requiredCapability}'.`,
      };
    }
  }

  return { allowed: true };
}

function canonicalPayload(envelope: Omit<AgentProtocolEnvelope, 'signature'>): string {
  return JSON.stringify({
    protocolVersion: envelope.protocolVersion,
    messageId: envelope.messageId,
    correlationId: envelope.correlationId,
    idempotencyKey: envelope.idempotencyKey,
    taskId: envelope.taskId,
    workflowId: envelope.workflowId,
    senderAgent: envelope.senderAgent,
    receiverAgent: envelope.receiverAgent,
    messageType: envelope.messageType,
    payload: envelope.payload,
    issuedAt: envelope.issuedAt,
    deadlineAt: envelope.deadlineAt,
  });
}

async function computeHmacHex(data: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export interface AgentExecutionContext {
  readonly agentId: AgentId;
  readonly authenticated: true;
}

const TRUSTED_CONTEXTS = new WeakSet<AgentExecutionContext>();

export class AgentContextAuthority {
  issueContext(agentId: AgentId): AgentExecutionContext {
    if (!getAgentById(agentId)) {
      throw new Error(`Cannot issue execution context for unknown agent: '${agentId}'.`);
    }
    const ctx: AgentExecutionContext = Object.freeze({
      agentId,
      authenticated: true,
    });
    TRUSTED_CONTEXTS.add(ctx);
    return ctx;
  }

  isTrusted(ctx: AgentExecutionContext): boolean {
    return Boolean(ctx && ctx.authenticated === true && TRUSTED_CONTEXTS.has(ctx));
  }
}

export async function deriveAgentSigningKey(masterSecret: string, agentId: AgentId): Promise<string> {
  return computeHmacHex(`agent-identity:${agentId}`, masterSecret);
}

export async function signEnvelope(
  envelope: Omit<AgentProtocolEnvelope, 'signature'>,
  secret: string
): Promise<AgentProtocolEnvelope> {
  if (!secret) throw new Error('Protocol signing secret is required.');
  const agentKey = await deriveAgentSigningKey(secret, envelope.senderAgent);
  const signature = await computeHmacHex(canonicalPayload(envelope), agentKey);
  return { ...envelope, signature };
}

export async function verifyEnvelope(
  envelope: AgentProtocolEnvelope,
  secret: string,
  nowMs: number = Date.now()
): Promise<{ valid: boolean; reason?: string; expired?: boolean }> {
  if (envelope.protocolVersion !== PROTOCOL_VERSION) {
    return { valid: false, reason: `Unsupported protocol version: '${envelope.protocolVersion}'.` };
  }
  const deadlineMs = Date.parse(envelope.deadlineAt);
  if (!Number.isFinite(deadlineMs) || nowMs > deadlineMs) {
    return { valid: false, reason: 'Message deadline expired.', expired: true };
  }
  if (!secret) {
    return { valid: false, reason: 'Protocol verification secret is missing.' };
  }
  const { signature, ...unsigned } = envelope;
  const agentKey = await deriveAgentSigningKey(secret, envelope.senderAgent);
  const expected = await computeHmacHex(canonicalPayload(unsigned), agentKey);
  if (!constantTimeEqual(signature, expected)) {
    return { valid: false, reason: 'Invalid envelope signature.' };
  }
  return { valid: true };
}

export function reconstructEnvelopeFromRecord(record: AgentMessageRecord): AgentProtocolEnvelope | null {
  const meta = record.payload._aegisProtocol as Record<string, unknown> | undefined;
  if (
    !meta ||
    typeof meta.protocolVersion !== 'string' ||
    typeof meta.messageId !== 'string' ||
    typeof meta.issuedAt !== 'string' ||
    typeof meta.deadlineAt !== 'string' ||
    typeof meta.signature !== 'string'
  ) {
    return null;
  }
  const cleanPayload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record.payload)) {
    if (k !== '_aegisProtocol') {
      cleanPayload[k] = v;
    }
  }
  return {
    protocolVersion: meta.protocolVersion as typeof PROTOCOL_VERSION,
    messageId: meta.messageId,
    correlationId: record.correlationId,
    idempotencyKey: record.idempotencyKey,
    taskId: record.taskId,
    workflowId: record.workflowId,
    senderAgent: record.senderAgent,
    receiverAgent: record.receiverAgent,
    messageType: record.messageType,
    payload: cleanPayload,
    issuedAt: meta.issuedAt,
    deadlineAt: meta.deadlineAt,
    signature: meta.signature,
  };
}

export interface SendDelegationInput {
  taskId: string;
  workflowId: string;
  receiverAgent: AgentId;
  messageType: AgentMessageType;
  payload: Record<string, unknown>;
  requiredCapability?: string;
  correlationId?: string;
  idempotencyKey?: string;
  timeoutMs?: number;
}

export class InterAgentProtocolRouter {
  constructor(
    private readonly bus: AgentCommunicationBus,
    private readonly secret: string,
    private readonly auditRepo: ProtocolAuditRepository = new InMemoryProtocolAuditRepository(),
    private readonly contextAuthority: AgentContextAuthority = new AgentContextAuthority()
  ) {
    if (!secret || secret.trim().length < 16) {
      throw new Error('BLOCKED_CONFIGURATION: InterAgentProtocolRouter requires a valid signing secret.');
    }
  }

  async sendDelegationFromContext(
    ctx: AgentExecutionContext,
    input: SendDelegationInput
  ): Promise<{
    accepted: boolean;
    envelope?: AgentProtocolEnvelope;
    reason?: string;
  }> {
    if (!this.contextAuthority.isTrusted(ctx)) {
      const reason = 'Untrusted or fabricated sender execution context.';
      await this.recordAudit('untrusted', input.correlationId ?? input.workflowId, ctx?.agentId ?? 'jarvis', input.receiverAgent, 'rejected', reason);
      return { accepted: false, reason };
    }

    const senderAgent = ctx.agentId;
    const auth = canAgentAcceptDelegation(senderAgent, input.receiverAgent, input.requiredCapability);
    const messageId = `msg-${crypto.randomUUID()}`;
    const correlationId = input.correlationId ?? `corr-${crypto.randomUUID()}`;

    if (!auth.allowed) {
      await this.recordAudit(messageId, correlationId, senderAgent, input.receiverAgent, 'rejected', auth.reason);
      return { accepted: false, reason: auth.reason };
    }

    const nowMs = Date.now();
    const timeoutMs = Math.max(1, input.timeoutMs ?? 30_000);
    const unsigned: Omit<AgentProtocolEnvelope, 'signature'> = {
      protocolVersion: PROTOCOL_VERSION,
      messageId,
      correlationId,
      idempotencyKey:
        input.idempotencyKey ?? `${input.workflowId}:${senderAgent}:${input.receiverAgent}:${input.messageType}:${input.taskId}`,
      taskId: input.taskId,
      workflowId: input.workflowId,
      senderAgent,
      receiverAgent: input.receiverAgent,
      messageType: input.messageType,
      payload: input.payload,
      issuedAt: new Date(nowMs).toISOString(),
      deadlineAt: new Date(nowMs + timeoutMs).toISOString(),
    };

    const envelope = await signEnvelope(unsigned, this.secret);

    try {
      const dispatchRes = await this.bus.dispatch({
        messageId: envelope.messageId,
        taskId: envelope.taskId,
        workflowId: envelope.workflowId,
        senderAgent: envelope.senderAgent,
        receiverAgent: envelope.receiverAgent,
        messageType: envelope.messageType,
        payload: {
          ...envelope.payload,
          _aegisProtocol: {
            protocolVersion: envelope.protocolVersion,
            messageId: envelope.messageId,
            issuedAt: envelope.issuedAt,
            deadlineAt: envelope.deadlineAt,
            signature: envelope.signature,
          },
        },
        correlationId: envelope.correlationId,
        idempotencyKey: envelope.idempotencyKey,
      });

      if (!dispatchRes.saved) {
        await this.recordAudit(messageId, correlationId, senderAgent, input.receiverAgent, 'rejected', 'Duplicate idempotencyKey.');
        return { accepted: false, reason: 'Duplicate idempotencyKey.' };
      }

      await this.recordAudit(messageId, correlationId, senderAgent, input.receiverAgent, 'dispatched');
      return { accepted: true, envelope };
    } catch (err) {
      const reason = (err as Error).message;
      await this.recordAudit(messageId, correlationId, senderAgent, input.receiverAgent, 'failed', reason);
      return { accepted: false, reason };
    }
  }

  async acknowledgeWithContext(
    ctx: AgentExecutionContext,
    envelope: AgentProtocolEnvelope,
    nowMs: number = Date.now()
  ): Promise<{ ok: boolean; reason?: string }> {
    if (!this.contextAuthority.isTrusted(ctx)) {
      const reason = 'Untrusted or fabricated receiver execution context.';
      await this.recordAudit(envelope.messageId, envelope.correlationId, envelope.senderAgent, ctx?.agentId ?? 'jarvis', 'rejected', reason);
      return { ok: false, reason };
    }

    const receiverAgent = ctx.agentId;
    if (envelope.receiverAgent !== receiverAgent) {
      const reason = `Receiver mismatch: expected '${envelope.receiverAgent}', got '${receiverAgent}'.`;
      await this.recordAudit(envelope.messageId, envelope.correlationId, envelope.senderAgent, receiverAgent, 'rejected', reason);
      return { ok: false, reason };
    }

    const persisted = await this.bus.listByTask(envelope.taskId);
    const matchingRecord = persisted.find((r) => r.id === envelope.messageId);
    if (!matchingRecord) {
      const reason = `Message '${envelope.messageId}' does not exist in persistent storage.`;
      await this.recordAudit(envelope.messageId, envelope.correlationId, envelope.senderAgent, receiverAgent, 'rejected', reason);
      return { ok: false, reason };
    }

    const verified = await verifyEnvelope(envelope, this.secret, nowMs);
    if (!verified.valid) {
      await this.recordAudit(
        envelope.messageId,
        envelope.correlationId,
        envelope.senderAgent,
        receiverAgent,
        verified.expired ? 'expired' : 'rejected',
        verified.reason
      );
      return { ok: false, reason: verified.reason };
    }

    const acquired = await this.auditRepo.tryAcknowledge(
      envelope.messageId,
      receiverAgent,
      new Date(nowMs).toISOString()
    );
    if (!acquired) {
      const hasAudit = await this.auditRepo.hasAcknowledgedAudit(envelope.messageId);
      if (!hasAudit) {
        await this.recordAudit(
          envelope.messageId,
          envelope.correlationId,
          envelope.senderAgent,
          receiverAgent,
          'acknowledged',
          'recovered_missing_audit'
        );
      }
      return { ok: false, reason: `Message '${envelope.messageId}' was already acknowledged.` };
    }

    await this.recordAudit(envelope.messageId, envelope.correlationId, envelope.senderAgent, receiverAgent, 'acknowledged');
    return { ok: true };
  }

  async getAuditTrail(correlationId?: string): Promise<readonly ProtocolAuditEntry[]> {
    return this.auditRepo.listByCorrelation(correlationId);
  }

  private async recordAudit(
    messageId: string,
    correlationId: string,
    senderAgent: AgentId,
    receiverAgent: AgentId,
    action: ProtocolAuditEntry['action'],
    reason?: string
  ): Promise<void> {
    await this.auditRepo.append({
      auditId: `audit-${crypto.randomUUID()}`,
      messageId,
      correlationId,
      senderAgent,
      receiverAgent,
      action,
      reason,
      timestamp: new Date().toISOString(),
    });
  }
}
