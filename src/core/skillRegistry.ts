import type { AgentId, SkillDefinition } from './types';

export const CORE_SKILLS: readonly SkillDefinition[] = [
  {
    id: 'jarvis.briefing',
    name: 'Personal Briefing',
    ownerAgent: 'jarvis',
    version: '1.0.0',
    description: 'Synthesizes daily tasks, agent health, and approved personal context.',
    requiredPermissions: ['tasks:read', 'agents:read'],
    status: 'active',
  },
  {
    id: 'commander.decompose',
    name: 'Task Decomposition',
    ownerAgent: 'commander',
    version: '1.0.0',
    description: 'Breaks user objectives into specialist agent assignments.',
    requiredPermissions: ['tasks:write', 'agents:delegate'],
    status: 'active',
  },
  {
    id: 'research.verify_sources',
    name: 'Source Verification',
    ownerAgent: 'research',
    version: '1.0.0',
    description: 'Validates external references and official documentation.',
    requiredPermissions: ['research:read'],
    status: 'active',
  },
  {
    id: 'auditor.security_review',
    name: 'Security & Logic Audit',
    ownerAgent: 'auditor',
    version: '1.0.0',
    description: 'Independently verifies outputs, code, and security boundaries.',
    requiredPermissions: ['audit:read', 'audit:write'],
    status: 'active',
  },
  {
    id: 'automation.quota_guard',
    name: 'Quota Guard',
    ownerAgent: 'automation',
    version: '1.0.0',
    description: 'Monitors free-tier token budgets and pauses workflows on exhaustion.',
    requiredPermissions: ['usage:read', 'tasks:pause'],
    status: 'active',
  },
];

export function getAllSkills(): readonly SkillDefinition[] {
  return CORE_SKILLS;
}

export function getSkillsByAgent(agentId: AgentId): SkillDefinition[] {
  return CORE_SKILLS.filter((s) => s.ownerAgent === agentId);
}
