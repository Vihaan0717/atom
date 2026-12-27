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

  if (sender.authorityTier === 'specialist' && (receiver.authorityTier === 'executive' || receiver.authorityTier === 'orchestrator')) {
    return {
      allowed: false,
      reason: `Specialist '${senderAgent}' cannot delegate upward to '${receiverAgent}' (${receiver.authorityTier}).`,
    };
  }

  if (requiredCapability) {
    const hasCap = receiver.capabilities.some((c) => c.toLowerCase() === requiredCapability.trim().toLowerCase());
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
  const p = record.payload;
  if (
    typeof p._protocolVersion !== 'string' ||
    typeof p._messageId !== 'string' ||
    typeof p._issuedAt !== 'string' ||
    typeof p._deadlineAt !== 'string' ||
    typeof p._signature !== 'string'
  ) {
    return null;
  }
  const cleanPayload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p)) {
    if (!k.startsWith('_')) {
      cleanPayload[k] = v;
    }
  }
  return {
    protocolVersion: p._protocolVersion as typeof PROTOCOL_VERSION,
    messageId: p._messageId,
    correlationId: record.correlationId,
    idempotencyKey: record.idempotencyKey,
    taskId: record.taskId,
    workflowId: record.workflowId,
    senderAgent: record.senderAgent,
    receiverAgent: record.receiverAgent,
    messageType: record.messageType,
    payload: cleanPayload,
    issuedAt: p._issuedAt,
    deadlineAt: p._deadlineAt,
    signature: p._signature,
  };
}

export interface SendDelegationInput {
  taskId: string;
  workflowId: string;
  senderAgent: AgentId;
  receiverAgent: AgentId;
  messageType: AgentMessageType;
  payload: Record<string, unknown>;
  requiredCapability?: string;
  correlationId?: string;
  idempotencyKey?: string;
  timeoutMs?: number;
}

export class InterAgentProtocolRouter {
  private readonly auditLog: ProtocolAuditEntry[] = [];

  constructor(
    private readonly bus: AgentCommunicationBus,
    private readonly secret: string
  ) {}

  async sendDelegation(input: SendDelegationInput): Promise<{
    accepted: boolean;
    envelope?: AgentProtocolEnvelope;
    reason?: string;
  }> {
    const auth = canAgentAcceptDelegation(
      input.senderAgent,
      input.receiverAgent,
      input.requiredCapability
    );
    const messageId = `msg-${crypto.randomUUID()}`;
    const correlationId = input.correlationId ?? `corr-${crypto.randomUUID()}`;

    if (!auth.allowed) {
      this.recordAudit(messageId, correlationId, input.senderAgent, input.receiverAgent, 'rejected', auth.reason);
      return { accepted: false, reason: auth.reason };
    }

    const nowMs = Date.now();
    const timeoutMs = Math.max(1, input.timeoutMs ?? 30_000);
    const unsigned: Omit<AgentProtocolEnvelope, 'signature'> = {
      protocolVersion: PROTOCOL_VERSION,
      messageId,
      correlationId,
      idempotencyKey:
        input.idempotencyKey ?? `${input.workflowId}:${input.senderAgent}:${input.receiverAgent}:${input.messageType}:${input.taskId}`,
      taskId: input.taskId,
      workflowId: input.workflowId,
      senderAgent: input.senderAgent,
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
          _protocolVersion: envelope.protocolVersion,
          _messageId: envelope.messageId,
          _issuedAt: envelope.issuedAt,
          _deadlineAt: envelope.deadlineAt,
          _signature: envelope.signature,
        },
        correlationId: envelope.correlationId,
        idempotencyKey: envelope.idempotencyKey,
      });

      if (!dispatchRes.saved) {
        this.recordAudit(messageId, correlationId, input.senderAgent, input.receiverAgent, 'rejected', 'Duplicate idempotencyKey.');
        return { accepted: false, reason: 'Duplicate idempotencyKey.' };
      }

      this.recordAudit(messageId, correlationId, input.senderAgent, input.receiverAgent, 'dispatched');
      return { accepted: true, envelope };
    } catch (err) {
      const reason = (err as Error).message;
      this.recordAudit(messageId, correlationId, input.senderAgent, input.receiverAgent, 'failed', reason);
      return { accepted: false, reason };
    }
  }

  async sendDelegationFromContext(
    ctx: AgentExecutionContext,
    input: Omit<SendDelegationInput, 'senderAgent'>
  ) {
    if (!ctx.authenticated) {
      throw new Error('Unauthenticated sender context.');
    }
    return this.sendDelegation({ ...input, senderAgent: ctx.agentId });
  }

  async acknowledgeWithContext(
    ctx: AgentExecutionContext,
    envelope: AgentProtocolEnvelope,
    nowMs: number = Date.now()
  ) {
    if (!ctx.authenticated) {
      return { ok: false, reason: 'Unauthenticated receiver context.' };
    }
    return this.acknowledge(envelope, ctx.agentId, nowMs);
  }

  async acknowledge(
    envelope: AgentProtocolEnvelope,
    receiverAgent: AgentId,
    nowMs: number = Date.now()
  ): Promise<{ ok: boolean; reason?: string }> {
    if (envelope.receiverAgent !== receiverAgent) {
      const reason = `Receiver mismatch: expected '${envelope.receiverAgent}', got '${receiverAgent}'.`;
      this.recordAudit(envelope.messageId, envelope.correlationId, envelope.senderAgent, receiverAgent, 'rejected', reason);
      return { ok: false, reason };
    }

    const verified = await verifyEnvelope(envelope, this.secret, nowMs);
    if (!verified.valid) {
      this.recordAudit(
        envelope.messageId,
        envelope.correlationId,
        envelope.senderAgent,
        receiverAgent,
        verified.expired ? 'expired' : 'rejected',
        verified.reason
      );
      return { ok: false, reason: verified.reason };
    }

    this.recordAudit(envelope.messageId, envelope.correlationId, envelope.senderAgent, receiverAgent, 'acknowledged');
    return { ok: true };
  }

  getAuditTrail(correlationId?: string): readonly ProtocolAuditEntry[] {
    const entries = correlationId
      ? this.auditLog.filter((entry) => entry.correlationId === correlationId)
      : this.auditLog;
    return entries.map((entry) => Object.freeze({ ...entry }));
  }

  private recordAudit(
    messageId: string,
    correlationId: string,
    senderAgent: AgentId,
    receiverAgent: AgentId,
    action: ProtocolAuditEntry['action'],
    reason?: string
  ): void {
    this.auditLog.push(
      Object.freeze({
        auditId: `audit-${crypto.randomUUID()}`,
        messageId,
        correlationId,
        senderAgent,
        receiverAgent,
        action,
        reason,
        timestamp: new Date().toISOString(),
      })
    );
  }
}
