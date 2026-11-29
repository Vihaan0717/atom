import type { AgentId } from './types';

export interface ToolDefinition {
  id: string;
  name: string;
  ownerAgent: AgentId;
  description: string;
  requiredPermission: string;
  status: 'active' | 'disabled';
}

export const CORE_TOOLS: readonly ToolDefinition[] = [
  {
    id: 'tool.d1_tasks',
    name: 'D1 Task Persistence',
    ownerAgent: 'commander',
    description: 'Reads and writes persistent tasks and workflow runs in Cloudflare D1.',
    requiredPermission: 'tasks:write',
    status: 'active',
  },
  {
    id: 'tool.security_gateway',
    name: 'Security & Permission Gateway',
    ownerAgent: 'auditor',
    description: 'Validates agent permissions and records immutable audit logs.',
    requiredPermission: 'audit:write',
    status: 'active',
  },
  {
    id: 'tool.quota_guard',
    name: 'Free-Tier Quota Guard',
    ownerAgent: 'automation',
    description: 'Tracks daily token/request usage and pauses tasks on exhaustion.',
    requiredPermission: 'usage:read',
    status: 'active',
  },
  {
    id: 'tool.mock_llm',
    name: 'Mock Model Adapter',
    ownerAgent: 'jarvis',
    description: 'Deterministic zero-cost inference adapter for Phase 1.',
    requiredPermission: 'agents:delegate',
    status: 'active',
  },
];

export function getAllTools(): readonly ToolDefinition[] {
  return CORE_TOOLS;
}
