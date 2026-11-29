import type { AgentId } from './types';

export type SwarmEventType =
  | 'objective.received'
  | 'objective.interpreted'
  | 'workflow.created'
  | 'workflow.started'
  | 'workflow.paused'
  | 'workflow.resumed'
  | 'workflow.completed'
  | 'workflow.failed'
  | 'workflow.cancelled'
  | 'plan.generated'
  | 'node.started'
  | 'node.completed'
  | 'node.failed'
  | 'worker.created'
  | 'worker.completed'
  | 'message.sent'
  | 'quota.exhausted';

export interface SwarmEvent {
  seq: number;
  id: string;
  eventType: SwarmEventType;
  taskId?: string;
  workflowId?: string;
  agentId?: AgentId;
  workerId?: string;
  correlationId: string;
  severity: 'info' | 'warn' | 'error';
  payload: Record<string, unknown>;
  createdAt: string;
}

export class SwarmEventBus {
  private events: SwarmEvent[] = [];
  private seq = 1;

  emit(input: Omit<SwarmEvent, 'seq' | 'id' | 'createdAt'>): SwarmEvent {
    const ev: SwarmEvent = {
      ...input,
      seq: this.seq++,
      id: `evt-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    };
    this.events.push(ev);
    return ev;
  }

  listSince(cursorSeq = 0): SwarmEvent[] {
    return this.events.filter((e) => e.seq > cursorSeq);
  }
}
