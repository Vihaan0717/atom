import { getAgentById } from './agentRegistry';
import type { FailureMemoryService } from './failureMemoryService';
import type { SecurityGateway } from './securityGateway';
import type { TaskStore } from './taskStore';
import type { AgentId, TaskRecord } from './types';

export interface DelegationStep {
  step: number;
  agentId: AgentId;
  action: string;
  preventiveChecklist?: string[];
}

export interface CommanderPlan {
  taskId: string;
  steps: DelegationStep[];
}

/**
 * Commander (Agent 02) — Swarm Orchestrator.
 * Decomposes objectives into specialist agent assignments.
 */
export class CommanderService {
  constructor(
    private readonly gateway: SecurityGateway,
    private readonly tasks: TaskStore,
    private readonly failureMemory?: FailureMemoryService,
  ) {}

  decomposeAndAssign(task: TaskRecord, targetAgents?: AgentId[]): CommanderPlan {
    const perm = this.gateway.checkPermission('commander', 'agents:delegate', task.id);
    if (!perm.allowed) {
      throw new Error(perm.reason);
    }

    const steps: DelegationStep[] = [];
    let stepNum = 1;

    if (targetAgents && targetAgents.length > 0) {
      for (const agentId of targetAgents) {
        const def = getAgentById(agentId);
        if (!def) {
          throw new Error(`Unknown agent ID '${agentId}' in explicit dispatch.`);
        }
        if (agentId === 'auditor') continue;
        steps.push({
          step: stepNum++,
          agentId,
          action: `Execute explicit assignment for ${def.name} (${def.role})`,
        });
      }
      steps.push({ step: stepNum++, agentId: 'auditor', action: 'Independent verification & audit' });
      this.tasks.updateStatus(task.id, 'in_progress');
      return { taskId: task.id, steps };
    }

    const lower = task.description.toLowerCase();

    if (lower.includes('research') || lower.includes('find') || lower.includes('compare')) {
      steps.push({ step: stepNum++, agentId: 'research', action: 'Gather & verify sources' });
    }
    if (lower.includes('code') || lower.includes('build') || lower.includes('fix')) {
      const risk = this.failureMemory?.predictFailureRisk(task.id, 'developer', 'BUILD_FAILURE', 'src/core/auth.ts');
      steps.push({
        step: stepNum++,
        agentId: 'developer',
        action: 'Implement & test in sandbox',
        preventiveChecklist: risk?.recommendedPreventiveChecks,
      });
    }
    if (lower.includes('budget') || lower.includes('finance') || lower.includes('calendar')) {
      steps.push({ step: stepNum++, agentId: 'analyst', action: 'Analyze personal/finance data' });
    }

    if (steps.length === 0) {
      steps.push({ step: stepNum++, agentId: 'research', action: 'Analyze objective requirements' });
    }

    steps.push({ step: stepNum++, agentId: 'auditor', action: 'Independent verification & audit' });
    this.tasks.updateStatus(task.id, 'in_progress');

    return { taskId: task.id, steps };
  }
}
