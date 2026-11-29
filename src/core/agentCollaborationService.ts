import type { AgentId } from './types';

export type CollaborationMessageType =
  | 'QUESTION'
  | 'PROPOSAL'
  | 'EVIDENCE'
  | 'CRITIQUE'
  | 'DISSENT'
  | 'DECISION';

export interface CollaborationMessage {
  id: string;
  threadId: string;
  senderAgent: AgentId;
  messageType: CollaborationMessageType;
  content: string;
  createdAt: string;
}

export interface MistakeRecord {
  id: string;
  agentId: AgentId;
  taskId: string;
  error: string;
  rootCauseHypothesis: string;
  preventiveRule: string;
  createdAt: string;
}

export class AgentCollaborationService {
  private threads = new Map<string, CollaborationMessage[]>();
  private mistakes: MistakeRecord[] = [];

  constructor(private readonly maxTurnsPerThread = 12) {}

  postMessage(
    threadId: string,
    senderAgent: AgentId,
    messageType: CollaborationMessageType,
    content: string,
  ): CollaborationMessage {
    const list = this.threads.get(threadId) ?? [];
    if (list.length >= this.maxTurnsPerThread) {
      throw new Error(`Collaboration thread '${threadId}' reached max turn limit (${this.maxTurnsPerThread}).`);
    }
    const msg: CollaborationMessage = {
      id: `col-${crypto.randomUUID()}`,
      threadId,
      senderAgent,
      messageType,
      content,
      createdAt: new Date().toISOString(),
    };
    list.push(msg);
    this.threads.set(threadId, list);
    return msg;
  }

  getThread(threadId: string): CollaborationMessage[] {
    return [...(this.threads.get(threadId) ?? [])];
  }

  recordMistake(input: Omit<MistakeRecord, 'id' | 'createdAt'>): MistakeRecord {
    const rec: MistakeRecord = {
      ...input,
      id: `mst-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    };
    this.mistakes.unshift(rec);
    return rec;
  }

  listMistakes(agentId?: AgentId): MistakeRecord[] {
    return agentId ? this.mistakes.filter((m) => m.agentId === agentId) : [...this.mistakes];
  }
}
