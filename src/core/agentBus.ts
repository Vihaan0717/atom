import { getAgentById } from './agentRegistry';
import type { MessageLifecycleManager } from './messageLifecycle';
import type {
  AgentMessageRecord,
  AgentMessageRepository,
  AgentMessageType,
} from './repositories';
import type { AgentId } from './types';

const VALID_MESSAGE_TYPES = new Set<AgentMessageType>([
  'task.created',
  'task.assigned',
  'agent.started',
  'agent.completed',
  'agent.failed',
  'agent.needs_input',
  'agent.handoff',
  'research.completed',
  'analysis.completed',
  'audit.requested',
  'audit.completed',
  'workflow.paused',
  'workflow.resumed',
]);

const SENSITIVE_KEY_PATTERN = /(password|pin|upi|secret|token|api_key|bank_account|card_number)/i;

export interface DispatchMessageInput {
  messageId?: string;
  taskId: string;
  workflowId: string;
  senderAgent: AgentId;
  receiverAgent: AgentId;
  messageType: AgentMessageType;
  payload: Record<string, unknown>;
  correlationId?: string;
  idempotencyKey?: string;
}

/**
 * Shared structured agent communication bus.
 * Validates sender/receiver, message type, payload, and idempotency.
 */
export class AgentCommunicationBus {
  constructor(
    private readonly repo: AgentMessageRepository,
    private readonly lifecycle?: MessageLifecycleManager
  ) {}

  async dispatch(input: DispatchMessageInput): Promise<{ saved: boolean; message: AgentMessageRecord }> {
    if (!getAgentById(input.senderAgent)) {
      throw new Error(`Unknown sender agent: '${input.senderAgent}'`);
    }
    if (!getAgentById(input.receiverAgent)) {
      throw new Error(`Unknown receiver agent: '${input.receiverAgent}'`);
    }
    if (!VALID_MESSAGE_TYPES.has(input.messageType)) {
      throw new Error(`Unsupported message type: '${input.messageType}'`);
    }
    if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload)) {
      throw new Error('Message payload must be a non-null JSON object.');
    }

    for (const key of Object.keys(input.payload)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        throw new Error(`Sensitive field '${key}' is forbidden in shared agent messages.`);
      }
    }

    const id = input.messageId ?? `msg-${crypto.randomUUID()}`;
    const record: AgentMessageRecord = {
      id,
      taskId: input.taskId,
      workflowId: input.workflowId,
      senderAgent: input.senderAgent,
      receiverAgent: input.receiverAgent,
      messageType: input.messageType,
      payload: input.payload,
      status: 'pending',
      correlationId: input.correlationId ?? input.workflowId,
      idempotencyKey:
        input.idempotencyKey ??
        `${input.workflowId}:${input.senderAgent}:${input.receiverAgent}:${input.messageType}:${Date.now()}:${Math.random()}`,
      createdAt: new Date().toISOString(),
    };

    const result = await this.repo.save(record);
    // Reconcile lifecycle and delivery on both initial save and idempotent retry
    if (this.lifecycle) {
      const existing = await this.lifecycle.get(record.id);
      if (!existing) {
        await this.lifecycle.enqueue({
          messageId: record.id,
          idempotencyKey: record.idempotencyKey,
          senderAgent: record.senderAgent,
          receiverAgent: record.receiverAgent,
          deadlineAtMs: Date.now() + 30_000,
        });
      }
      const afterEnqueue = existing ?? (await this.lifecycle.get(record.id));
      if (afterEnqueue?.state === 'queued') {
        await this.lifecycle.markDispatched(record.id);
      }
    }
    if (result.saved || result.message.status === 'pending') {
      await this.repo.markDelivered(result.message.id);
      record.status = 'delivered';
      record.deliveredAt = new Date().toISOString();
    }
    return result;
  }

  async listByTask(taskId: string): Promise<AgentMessageRecord[]> {
    return this.repo.listByTask(taskId);
  }
}
