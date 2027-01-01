import type { AgentDefinition, AgentId } from './types';

/**
 * Fixed 9-agent registry for AEGIS 3.0.
 * New capabilities must be added as skills/tools, never by adding more core agents.
 */
export const CORE_AGENTS: readonly AgentDefinition[] = [
  {
    id: 'jarvis',
    code: '01',
    name: 'JARVIS',
    role: 'Personal Executive Intelligence',
    authorityTier: 'executive',
    status: 'operational',
    capabilities: ['voice-interface', 'intent-recognition', 'personal-briefing', 'delegation'],
  },
  {
    id: 'commander',
    code: '02',
    name: 'Commander',
    role: 'Swarm Orchestrator',
    authorityTier: 'orchestrator',
    status: 'operational',
    capabilities: ['task-planning', 'delegation', 'parallel-execution', 'workflow-recovery'],
  },
  {
    id: 'research',
    code: '03',
    name: 'Research',
    role: 'Research & Intelligence',
    authorityTier: 'specialist',
    status: 'operational',
    capabilities: ['web-research', 'source-verification', 'documentation-analysis'],
  },
  {
    id: 'developer',
    code: '04',
    name: 'Developer',
    role: 'Software Engineering',
    authorityTier: 'specialist',
    status: 'operational',
    capabilities: ['code-analysis', 'debugging', 'test-generation', 'repository-management'],
  },
  {
    id: 'analyst',
    code: '05',
    name: 'Analyst',
    role: 'Analyst & Personal Intelligence',
    authorityTier: 'specialist',
    status: 'operational',
    capabilities: ['expense-analysis', 'budget-planning', 'calendar-analysis'],
  },
  {
    id: 'auditor',
    code: '06',
    name: 'Auditor',
    role: 'Auditor & Common Sense',
    authorityTier: 'auditor',
    status: 'operational',
    capabilities: ['fact-checking', 'code-audit', 'security-audit', 'common-sense-review'],
  },
  {
    id: 'automation',
    code: '07',
    name: 'Automation',
    role: 'Automation & Operations',
    authorityTier: 'specialist',
    status: 'operational',
    capabilities: ['scheduled-execution', 'health-monitoring', 'quota-protection'],
  },
  {
    id: 'memory',
    code: '08',
    name: 'Memory',
    role: 'Memory & Learning',
    authorityTier: 'specialist',
    status: 'operational',
    capabilities: ['rag-retrieval', 'knowledge-extraction', 'feedback-evaluation'],
  },
  {
    id: 'document',
    code: '09',
    name: 'Document',
    role: 'Document & Creative Production',
    authorityTier: 'specialist',
    status: 'operational',
    capabilities: ['document-processing', 'scriptwriting', 'storyboard-generation'],
  },
] as const;

export function getAllAgents(): readonly AgentDefinition[] {
  return CORE_AGENTS;
}

const VALID_AGENT_IDS = new Set<string>(CORE_AGENTS.map((a) => a.id));

/**
 * Maps historical persisted agent IDs (e.g. legacy 'business_development')
 * to the current 9-agent taxonomy without rewriting immutable audit history.
 */
export function normalizeLegacyAgentId(raw: unknown): AgentId {
  if (typeof raw === 'string') {
    if (raw === 'business_development') return 'analyst';
    if (VALID_AGENT_IDS.has(raw)) return raw as AgentId;
  }
  return 'jarvis';
}

export function getAgentById(id: AgentId): AgentDefinition | undefined {
  return CORE_AGENTS.find((a) => a.id === id);
}
