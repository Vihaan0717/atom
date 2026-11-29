import type { AgentId } from './types';

export type WorkerLifecycleStatus =
  | 'CREATED'
  | 'QUEUED'
  | 'ASSIGNED'
  | 'RUNNING'
  | 'WAITING'
  | 'BLOCKED'
  | 'COMPLETED'
  | 'FAILED'
  | 'RETRYING'
  | 'PAUSED'
  | 'CANCELLED';

export interface WorkerRoleTemplate {
  id: string;
  parentAgent: AgentId;
  title: string;
  department: string;
  defaultSkills: string[];
}

export interface WorkerInstance {
  id: string;
  parentAgentId: AgentId;
  specialistRole: string;
  taskId: string;
  workflowId: string;
  status: WorkerLifecycleStatus;
  createdAt: string;
  completedAt?: string;
  errorDetails?: string;
}

export const WORKER_ROLE_TEMPLATES: readonly WorkerRoleTemplate[] = [
  { id: 'eng.requirements', parentAgent: 'developer', title: 'Product Requirements Analyst', department: 'Software Engineering', defaultSkills: ['code-analysis'] },
  { id: 'eng.architect', parentAgent: 'developer', title: 'Solution Architect', department: 'Software Engineering', defaultSkills: ['code-analysis'] },
  { id: 'eng.frontend', parentAgent: 'developer', title: 'Frontend Developer', department: 'Software Engineering', defaultSkills: ['code-analysis', 'test-generation'] },
  { id: 'eng.backend', parentAgent: 'developer', title: 'Backend Developer', department: 'Software Engineering', defaultSkills: ['code-analysis', 'test-generation'] },
  { id: 'eng.database', parentAgent: 'developer', title: 'Database Engineer', department: 'Software Engineering', defaultSkills: ['code-analysis'] },
  { id: 'eng.test', parentAgent: 'developer', title: 'Test Engineer', department: 'Software Engineering', defaultSkills: ['test-generation'] },
  { id: 'eng.qa', parentAgent: 'developer', title: 'QA Engineer', department: 'Software Engineering', defaultSkills: ['test-generation'] },
  { id: 'eng.cicd', parentAgent: 'developer', title: 'CI/CD Engineer', department: 'Software Engineering', defaultSkills: ['deployment-preparation'] },
  { id: 'eng.browser', parentAgent: 'developer', title: 'Browser Automation Specialist', department: 'Software Engineering', defaultSkills: ['code-analysis'] },
  { id: 'res.web', parentAgent: 'research', title: 'Web Researcher', department: 'Research', defaultSkills: ['web-research'] },
  { id: 'res.docs', parentAgent: 'research', title: 'Documentation Researcher', department: 'Research', defaultSkills: ['documentation-analysis'] },
  { id: 'ana.finance', parentAgent: 'analyst', title: 'Financial Analyst', department: 'Analysis', defaultSkills: ['expense-analysis'] },
  { id: 'ana.calendar', parentAgent: 'analyst', title: 'Calendar Analyst', department: 'Analysis', defaultSkills: ['calendar-analysis'] },
  { id: 'aud.code', parentAgent: 'auditor', title: 'Code Reviewer', department: 'Auditing', defaultSkills: ['code-audit'] },
  { id: 'aud.security', parentAgent: 'auditor', title: 'Security Reviewer', department: 'Auditing', defaultSkills: ['security-audit'] },
  { id: 'ops.scheduler', parentAgent: 'automation', title: 'Scheduler Worker', department: 'Operations', defaultSkills: ['scheduled-execution'] },
  { id: 'mem.rag', parentAgent: 'memory', title: 'RAG Retrieval Worker', department: 'Memory', defaultSkills: ['rag-retrieval'] },
  { id: 'doc.script', parentAgent: 'document', title: 'Scriptwriter', department: 'Document & Creative', defaultSkills: ['scriptwriting'] },
  { id: 'sales.niche_researcher', parentAgent: 'business_development', title: 'Niche Researcher', department: 'Growth', defaultSkills: ['niche-discovery'] },
  { id: 'sales.market_analyst', parentAgent: 'business_development', title: 'Market Analyst', department: 'Growth', defaultSkills: ['niche-discovery'] },
  { id: 'sales.business_researcher', parentAgent: 'business_development', title: 'Business Researcher', department: 'Growth', defaultSkills: ['lead-qualification'] },
  { id: 'sales.contact_verifier', parentAgent: 'business_development', title: 'Contact Verifier', department: 'Growth', defaultSkills: ['lead-qualification'] },
  { id: 'sales.opportunity_analyst', parentAgent: 'business_development', title: 'Opportunity Analyst', department: 'Growth', defaultSkills: ['lead-qualification'] },
  { id: 'sales.lead_qualifier', parentAgent: 'business_development', title: 'Lead Qualifier', department: 'Growth', defaultSkills: ['lead-qualification'] },
  { id: 'sales.outreach_writer', parentAgent: 'business_development', title: 'Outreach Writer', department: 'Growth', defaultSkills: ['sales-kb'] },
  { id: 'sales.voice_caller', parentAgent: 'business_development', title: 'Voice Caller (Simulated)', department: 'Growth', defaultSkills: ['voice-telecaller'] },
  { id: 'sales.call_analyst', parentAgent: 'business_development', title: 'Call Analyst', department: 'Growth', defaultSkills: ['voice-telecaller'] },
  { id: 'sales.followup_coordinator', parentAgent: 'business_development', title: 'Follow-up Coordinator', department: 'Growth', defaultSkills: ['sales-kb'] },
  { id: 'sales.crm_manager', parentAgent: 'business_development', title: 'CRM Manager', department: 'Growth', defaultSkills: ['lead-qualification'] },
];

export class WorkerRuntimeService {
  private workers: WorkerInstance[] = [];

  constructor(private readonly maxConcurrentWorkers = 2) {}

  spawn(parentAgentId: AgentId, specialistRole: string, taskId: string, workflowId: string): WorkerInstance {
    const activeCount = this.workers.filter((w) => w.status === 'RUNNING').length;
    const status: WorkerLifecycleStatus = activeCount >= this.maxConcurrentWorkers ? 'QUEUED' : 'RUNNING';

    const instance: WorkerInstance = {
      id: `wrk-${crypto.randomUUID()}`,
      parentAgentId,
      specialistRole,
      taskId,
      workflowId,
      status,
      createdAt: new Date().toISOString(),
    };
    this.workers.unshift(instance);
    return instance;
  }

  complete(id: string): WorkerInstance | null {
    const w = this.workers.find((i) => i.id === id);
    if (!w) return null;
    w.status = 'COMPLETED';
    w.completedAt = new Date().toISOString();
    return w;
  }

  cancel(id: string): WorkerInstance | null {
    const w = this.workers.find((i) => i.id === id);
    if (!w) return null;
    w.status = 'CANCELLED';
    w.completedAt = new Date().toISOString();
    return w;
  }

  list(): WorkerInstance[] {
    return [...this.workers];
  }
}
