import type { AIProviderAdapter } from './aiAdapter';
import type { SecurityGateway } from './securityGateway';
import type { TaskStore } from './taskStore';
import type { AgentId, TaskRecord } from './types';

export interface JarvisCommandResult {
  reply: string;
  delegatedTo: AgentId;
  task: TaskRecord;
  pausedForQuota: boolean;
}

/**
 * JARVIS (Agent 01) — Personal Executive Intelligence.
 * Interprets user intent, enforces Security Gateway checks, and delegates to Commander.
 */
export class JarvisService {
  constructor(
    private readonly ai: AIProviderAdapter,
    private readonly gateway: SecurityGateway,
    private readonly tasks: TaskStore,
  ) {}

  async handleCommand(prompt: string): Promise<JarvisCommandResult> {
    const perm = this.gateway.checkPermission('jarvis', 'tasks:write', 'jarvis.command');
    if (!perm.allowed) {
      throw new Error(perm.reason);
    }

    const delegatePerm = this.gateway.checkPermission('jarvis', 'agents:delegate', 'commander');
    if (!delegatePerm.allowed) {
      throw new Error(delegatePerm.reason);
    }

    const aiResponse = await this.ai.generate({
      agentId: 'jarvis',
      prompt,
    });

    const task = this.tasks.create({
      title: prompt.length > 60 ? `${prompt.slice(0, 57)}...` : prompt,
      description: prompt,
      assignedAgent: 'commander',
      priority: 'normal',
      requestedBy: 'jarvis',
    });

    if (aiResponse.pausedForQuota) {
      this.tasks.updateStatus(task.id, 'paused_quota');
    }

    return {
      reply: aiResponse.content,
      delegatedTo: 'commander',
      task,
      pausedForQuota: Boolean(aiResponse.pausedForQuota),
    };
  }
}
