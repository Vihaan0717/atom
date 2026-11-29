import type { SecurityGateway } from './securityGateway';
import type { AgentId } from './types';

export type KnowledgeType =
  | 'SCIENTIFIC_FINDING'
  | 'TECHNICAL_KNOWLEDGE'
  | 'ENGINEERING_PATTERN'
  | 'OPERATIONAL_LESSON'
  | 'FAILURE_PREVENTION'
  | 'BUSINESS_INSIGHT'
  | 'PROCEDURAL_METHOD'
  | 'RESEARCH_GAP'
  | 'EXPERIMENT_RESULT';

export type KnowledgeReviewStatus =
  | 'PROPOSED'
  | 'AUDITOR_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'DISPUTED'
  | 'SUPERSEDED';

export type KnowledgeApplicationOutcome =
  | 'USEFUL'
  | 'PARTIALLY_USEFUL'
  | 'NOT_USEFUL'
  | 'OUTDATED'
  | 'CONFLICTING';

export interface CollectiveKnowledgeItem {
  id: string;
  title: string;
  knowledgeType: KnowledgeType;
  content: string;
  sourceAgent: AgentId;
  evidenceReferences: string[];
  intendedRecipients: AgentId[];
  status: KnowledgeReviewStatus;
  acceptedBy: AgentId[];
  version: number;
  createdAt: string;
}

export interface KnowledgeApplicationRecord {
  id: string;
  knowledgeId: string;
  consumingAgent: AgentId;
  taskId: string;
  outcome: KnowledgeApplicationOutcome;
  appliedAt: string;
}

export class CollectiveKnowledgeService {
  private items: CollectiveKnowledgeItem[] = [];
  private applications: KnowledgeApplicationRecord[] = [];

  constructor(private readonly gateway: SecurityGateway) {}

  proposeKnowledge(input: {
    title: string;
    knowledgeType: KnowledgeType;
    content: string;
    sourceAgent: AgentId;
    evidenceReferences: string[];
    intendedRecipients: AgentId[];
  }): CollectiveKnowledgeItem {
    if (input.evidenceReferences.length === 0) {
      throw new Error('Knowledge proposal requires at least one evidence reference.');
    }
    const item: CollectiveKnowledgeItem = {
      id: `ck-${crypto.randomUUID()}`,
      ...input,
      status: 'PROPOSED',
      acceptedBy: [],
      version: 1,
      createdAt: new Date().toISOString(),
    };
    this.items.unshift(item);
    return item;
  }

  reviewKnowledge(id: string, callingAgent: AgentId, decision: 'APPROVED' | 'REJECTED' | 'DISPUTED'): CollectiveKnowledgeItem {
    if (callingAgent !== 'auditor') {
      throw new Error(`Security policy forbids '${callingAgent}' from approving collective knowledge; Auditor required.`);
    }
    const perm = this.gateway.checkPermission('auditor', 'audit:write', `knowledge.${id}`);
    if (!perm.allowed) throw new Error(perm.reason);

    const item = this.items.find((i) => i.id === id);
    if (!item) throw new Error('Knowledge item not found.');
    item.status = decision;
    return item;
  }

  acceptKnowledge(id: string, recipientAgent: AgentId): CollectiveKnowledgeItem {
    const item = this.items.find((i) => i.id === id);
    if (!item) throw new Error('Knowledge item not found.');
    if (item.status !== 'APPROVED') {
      throw new Error(`Cannot accept knowledge in status '${item.status}'.`);
    }
    if (!item.intendedRecipients.includes(recipientAgent)) {
      throw new Error(`Agent '${recipientAgent}' is not an intended recipient.`);
    }
    if (!item.acceptedBy.includes(recipientAgent)) {
      item.acceptedBy.push(recipientAgent);
    }
    return item;
  }

  recordApplication(
    knowledgeId: string,
    consumingAgent: AgentId,
    taskId: string,
    outcome: KnowledgeApplicationOutcome,
  ): KnowledgeApplicationRecord {
    const item = this.items.find((i) => i.id === knowledgeId);
    if (!item || !item.acceptedBy.includes(consumingAgent)) {
      throw new Error(`Agent '${consumingAgent}' has not accepted knowledge '${knowledgeId}'.`);
    }
    const rec: KnowledgeApplicationRecord = {
      id: `app-${crypto.randomUUID()}`,
      knowledgeId,
      consumingAgent,
      taskId,
      outcome,
      appliedAt: new Date().toISOString(),
    };
    this.applications.unshift(rec);
    return rec;
  }

  listItems(): CollectiveKnowledgeItem[] {
    return [...this.items];
  }

  listApplications(): KnowledgeApplicationRecord[] {
    return [...this.applications];
  }
}
