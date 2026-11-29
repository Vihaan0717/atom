import type { CanonicalPaperRecord } from './researchProviders';
import type { SecurityGateway } from './securityGateway';
import type { AgentId } from './types';

export interface LiteratureReviewReport {
  id: string;
  researchQuestion: string;
  papersReviewed: number;
  preprintsCount: number;
  peerReviewedCount: number;
  limitations: string[];
  createdAt: string;
}

export type PublicationType = 'peer_reviewed' | 'preprint' | 'technical_report';

export interface ResearchPaperNote {
  paperId: string;
  title: string;
  authors: string[];
  doiOrArxivId: string;
  sourceUrl: string;
  publicationType: PublicationType;
  abstractOnly: boolean;
  methodology: string;
  findings: string;
  limitations: string;
  analystAgent: AgentId;
  analyzedAt: string;
}

export interface ResearchProposal {
  id: string;
  agentId: AgentId;
  researchQuestion: string;
  status: 'PROPOSED' | 'APPROVED' | 'RUNNING' | 'COMPLETED' | 'CANCELLED';
  createdAt: string;
}

export interface HypothesisRecord {
  id: string;
  proposingAgent: AgentId;
  researchQuestion: string;
  supportingEvidence: string[];
  contradictoryEvidence: string[];
  validationState: 'CANDIDATE_HYPOTHESIS' | 'EXPERIMENT_PROPOSED' | 'SUPPORTED' | 'REFUTED' | 'INCONCLUSIVE';
  createdAt: string;
}

export interface ExperimentRecord {
  id: string;
  hypothesisId: string;
  objective: string;
  baseline: string;
  evaluationMetric: string;
  status: 'proposed' | 'completed' | 'failed';
  actualResult?: string;
}

export const RESEARCH_PROVIDERS = [
  { id: 'openalex', name: 'OpenAlex', baseUrl: 'https://api.openalex.org', status: 'IMPLEMENTED_NOT_CONNECTED' },
  { id: 'crossref', name: 'Crossref', baseUrl: 'https://api.crossref.org', status: 'IMPLEMENTED_NOT_CONNECTED' },
  { id: 'arxiv', name: 'arXiv', baseUrl: 'https://export.arxiv.org/api/query', status: 'IMPLEMENTED_NOT_CONNECTED' },
] as const;

export class AutonomousResearchService {
  private proposals: ResearchProposal[] = [];
  private notes: ResearchPaperNote[] = [];
  private hypotheses: HypothesisRecord[] = [];
  private experiments: ExperimentRecord[] = [];

  constructor(private readonly gateway: SecurityGateway) {}

  proposeResearch(agentId: AgentId, researchQuestion: string): ResearchProposal {
    const perm = this.gateway.checkPermission(agentId, 'tasks:read', 'research.propose');
    if (!perm.allowed) throw new Error(perm.reason);

    const prop: ResearchProposal = {
      id: `rprop-${crypto.randomUUID()}`,
      agentId,
      researchQuestion,
      status: 'PROPOSED',
      createdAt: new Date().toISOString(),
    };
    this.proposals.unshift(prop);
    return prop;
  }

  recordPaperNote(note: Omit<ResearchPaperNote, 'analyzedAt'>): ResearchPaperNote {
    const full: ResearchPaperNote = { ...note, analyzedAt: new Date().toISOString() };
    this.notes.unshift(full);
    return full;
  }

  proposeHypothesis(input: {
    proposingAgent: AgentId;
    researchQuestion: string;
    supportingEvidence: string[];
    contradictoryEvidence?: string[];
  }): HypothesisRecord {
    const rec: HypothesisRecord = {
      id: `hyp-${crypto.randomUUID()}`,
      proposingAgent: input.proposingAgent,
      researchQuestion: input.researchQuestion,
      supportingEvidence: input.supportingEvidence,
      contradictoryEvidence: input.contradictoryEvidence ?? [],
      validationState: 'CANDIDATE_HYPOTHESIS',
      createdAt: new Date().toISOString(),
    };
    this.hypotheses.unshift(rec);
    return rec;
  }

  proposeExperiment(input: {
    hypothesisId: string;
    objective: string;
    baseline: string;
    evaluationMetric: string;
  }): ExperimentRecord {
    const hyp = this.hypotheses.find((h) => h.id === input.hypothesisId);
    if (!hyp) throw new Error('Hypothesis not found.');
    hyp.validationState = 'EXPERIMENT_PROPOSED';

    const exp: ExperimentRecord = {
      id: `exp-${crypto.randomUUID()}`,
      hypothesisId: input.hypothesisId,
      objective: input.objective,
      baseline: input.baseline,
      evaluationMetric: input.evaluationMetric,
      status: 'proposed',
    };
    this.experiments.unshift(exp);
    return exp;
  }

  listProposals(): ResearchProposal[] {
    return [...this.proposals];
  }

  listHypotheses(): HypothesisRecord[] {
    return [...this.hypotheses];
  }

  listExperiments(): ExperimentRecord[] {
    return [...this.experiments];
  }

  synthesizeLiteratureReview(researchQuestion: string, papers: CanonicalPaperRecord[]): LiteratureReviewReport {
    return {
      id: `lit-${crypto.randomUUID()}`,
      researchQuestion,
      papersReviewed: papers.length,
      preprintsCount: papers.filter((p) => p.publicationClass === 'PREPRINT').length,
      peerReviewedCount: papers.filter((p) => p.publicationClass === 'PEER_REVIEWED_CONFIRMED').length,
      limitations: [
        'Convenience sample; not an exhaustive systematic review.',
        'Abstract-only records do not include full-text experimental tables.',
      ],
      createdAt: new Date().toISOString(),
    };
  }
}
