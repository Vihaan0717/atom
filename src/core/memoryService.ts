import type { SecurityGateway } from './securityGateway';
import type { AgentId } from './types';

export type KnowledgeDomain =
  | 'general'
  | 'research'
  | 'development'
  | 'projects'
  | 'personal_planning'
  | 'finance';

export interface KnowledgeEntry {
  id: string;
  domain: KnowledgeDomain;
  title: string;
  content: string;
  provenance: string;
  createdAt: string;
}

export interface FeedbackEvent {
  id: string;
  taskId: string;
  rating: 'positive' | 'negative';
  comment: string;
  createdAt: string;
}

export interface ImprovementProposal {
  id: string;
  title: string;
  rationale: string;
  status: 'proposed' | 'tested' | 'approved';
  createdAt: string;
}

/**
 * Memory & Learning (Agent 08).
 * Enforces domain-level access controls (finance domain is isolated).
 */
export class MemoryService {
  private entries: KnowledgeEntry[] = [];
  private feedback: FeedbackEvent[] = [];
  private proposals: ImprovementProposal[] = [];

  constructor(private readonly gateway: SecurityGateway) {}

  ingest(
    agentId: AgentId,
    input: { domain: KnowledgeDomain; title: string; content: string; provenance: string },
  ): KnowledgeEntry {
    const perm = this.gateway.checkPermission(agentId, 'memory:write', `memory.${input.domain}`);
    if (!perm.allowed) throw new Error(perm.reason);

    const entry: KnowledgeEntry = {
      id: `mem-${crypto.randomUUID()}`,
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.entries.unshift(entry);
    return entry;
  }

  query(agentId: AgentId, queryText: string, domain?: KnowledgeDomain): KnowledgeEntry[] {
    if (domain === 'finance' && agentId !== 'analyst') {
      throw new Error(`Security policy forbids agent '${agentId}' from querying isolated 'finance' memory.`);
    }
    const q = queryText.toLowerCase();
    return this.entries.filter((e) => {
      if (e.domain === 'finance' && agentId !== 'analyst') return false;
      if (domain && e.domain !== domain) return false;
      return e.title.toLowerCase().includes(q) || e.content.toLowerCase().includes(q);
    });
  }

  recordFeedback(taskId: string, rating: 'positive' | 'negative', comment: string): FeedbackEvent {
    const ev: FeedbackEvent = {
      id: `fb-${crypto.randomUUID()}`,
      taskId,
      rating,
      comment,
      createdAt: new Date().toISOString(),
    };
    this.feedback.unshift(ev);
    return ev;
  }

  proposeImprovement(title: string, rationale: string): ImprovementProposal {
    if (/security|policy|permission|credential/i.test(title)) {
      throw new Error('Continual learning cannot propose modifications to security policies or credentials.');
    }
    const prop: ImprovementProposal = {
      id: `prop-${crypto.randomUUID()}`,
      title,
      rationale,
      status: 'proposed',
      createdAt: new Date().toISOString(),
    };
    this.proposals.unshift(prop);
    return prop;
  }

  listProposals(): ImprovementProposal[] {
    return [...this.proposals];
  }

  storeAgentMemory(
    agentId: AgentId,
    domain: KnowledgeDomain,
    title: string,
    content: string,
    provenance: string,
  ): KnowledgeEntry & { namespace: string } {
    const namespace = `agent:${agentId}:memory:${domain}`;
    const entry = this.ingest('memory', { domain, title, content, provenance: `${namespace}|${provenance}` });
    return { ...entry, namespace };
  }

  retrieveAgentMemory(requestingAgent: AgentId, targetAgent: AgentId, domain: KnowledgeDomain): KnowledgeEntry[] {
    if (requestingAgent !== targetAgent && requestingAgent !== 'auditor') {
      throw new Error(`Memory isolation forbids '${requestingAgent}' from reading '${targetAgent}' private namespace.`);
    }
    const prefix = `agent:${targetAgent}:memory:${domain}|`;
    return this.entries.filter((e) => e.provenance.startsWith(prefix));
  }
}
