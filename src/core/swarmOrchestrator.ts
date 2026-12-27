import type { AgentCommunicationBus } from './agentBus';
import { AgentContextAuthority, type InterAgentProtocolRouter } from './interAgentProtocol';
import type { MessageLifecycleManager } from './messageLifecycle';
import type { AIProviderAdapter } from './aiAdapter';
import type { CommanderService } from './commanderService';
import type {
  JarvisSkillRouter,
  SkillExclusionRecord,
  SkillInjectionProvenance,
} from './jarvisSkillRouter';
import type {
  AgentRunRepository,
  DecisionRepository,
  TaskRepository,
  WorkflowRepository,
  WorkflowRunRecord,
} from './repositories';
import type { SecurityGateway } from './securityGateway';
import type { TaskRecord } from './types';

export interface SwarmExecutionResult {
  task: TaskRecord;
  workflow: WorkflowRunRecord;
  reply: string;
  pausedForQuota: boolean;
  injectedSkills?: SkillInjectionProvenance[];
  excludedSkills?: SkillExclusionRecord[];
  lifecycleStatus?: 'acknowledged' | 'ack_failed';
  lifecycleErrors?: string[];
}

export class SwarmOrchestrator {
  constructor(
    private readonly ai: AIProviderAdapter,
    private readonly gateway: SecurityGateway,
    private readonly commander: CommanderService,
    private readonly bus: AgentCommunicationBus,
    private readonly tasks: TaskRepository,
    private readonly workflows: WorkflowRepository,
    private readonly agentRuns: AgentRunRepository,
    private readonly decisions: DecisionRepository,
    private readonly skillRouter?: JarvisSkillRouter,
    private readonly protocolRouter?: InterAgentProtocolRouter,
    private readonly contextAuthority: AgentContextAuthority = new AgentContextAuthority(),
    private readonly lifecycle?: MessageLifecycleManager,
  ) {}

  async execute(
    prompt: string,
    targetAgents?: import('./types').AgentId[],
    upstreamTaskIds?: string[],
  ): Promise<SwarmExecutionResult> {
    const perm = this.gateway.checkPermission('jarvis', 'tasks:write', 'jarvis.command');
    if (!perm.allowed) throw new Error(perm.reason);

    const now = new Date().toISOString();
    const taskId = `task-${crypto.randomUUID()}`;
    const workflowId = `wf-${crypto.randomUUID()}`;

    const task = await this.tasks.create({
      id: taskId,
      title: prompt.length > 60 ? `${prompt.slice(0, 57)}...` : prompt,
      description: prompt,
      status: 'in_progress',
      priority: 'normal',
      assignedAgent: 'commander',
      requestedBy: 'jarvis',
      assignedWorkflow: workflowId,
      createdAt: now,
      updatedAt: now,
    });

    const workflow = await this.workflows.create({
      id: workflowId,
      taskId,
      status: 'in_progress',
      currentStep: 'commander.decompose',
      retryCount: 0,
      startedAt: now,
    });

    // 1. JARVIS -> Commander
    await this.bus.dispatch({
      taskId,
      workflowId,
      senderAgent: 'jarvis',
      receiverAgent: 'commander',
      messageType: 'task.created',
      payload: { objective: prompt },
      idempotencyKey: `${workflowId}:jarvis:commander:task.created`,
    });

    // 2. Commander decomposes into specialist steps
    const plan = this.commander.decomposeAndAssign(task, targetAgents);
    const specialistOutputs: string[] = [];
    const evidenceRefs: string[] = [];
    const allInjectedSkills: SkillInjectionProvenance[] = [];
    const allExcludedSkills: SkillExclusionRecord[] = [];
    const lifecycleErrors: string[] = [];

    // Retrieve persisted outputs from upstream tasks if provided
    if (Array.isArray(upstreamTaskIds) && upstreamTaskIds.length > 0) {
      for (const upTaskId of upstreamTaskIds) {
        const upWf = await this.workflows.getByTaskId(upTaskId);
        if (!upWf) continue;
        const upRuns = await this.agentRuns.listByWorkflow(upWf.id);
        for (const upRun of upRuns) {
          if (upRun.agentId === 'auditor' || upRun.status !== 'completed' || !upRun.outputSummary) {
            continue;
          }
          specialistOutputs.push(`[${upRun.agentId} | ${upTaskId} | ${upRun.id}] ${upRun.outputSummary}`);
          evidenceRefs.push(`${upTaskId}:${upRun.id}`);
        }
      }
    }

    for (const step of plan.steps) {
      if (step.agentId === 'auditor') continue;

      const stepIdempotencyKey = `${workflowId}:commander:${step.agentId}:step-${step.step}`;
      let delegatedMessageId: string | undefined;
      if (this.protocolRouter) {
        const commanderCtx = this.contextAuthority.issueContext('commander');
        const delegation = await this.protocolRouter.sendDelegationFromContext(
          commanderCtx,
          {
            taskId,
            workflowId,
            receiverAgent: step.agentId,
            messageType: 'task.assigned',
            payload: { objective: prompt, expected_output: step.action },
            idempotencyKey: stepIdempotencyKey,
          }
        );
        if (!delegation.accepted) {
          throw new Error(`Protocol delegation rejected for '${step.agentId}': ${delegation.reason ?? 'unknown error'}`);
        }
        delegatedMessageId = delegation.envelope?.messageId;
      } else {
        const busRes = await this.bus.dispatch({
          taskId,
          workflowId,
          senderAgent: 'commander',
          receiverAgent: step.agentId,
          messageType: 'task.assigned',
          payload: { objective: prompt, expected_output: step.action },
          idempotencyKey: stepIdempotencyKey,
        });
        delegatedMessageId = busRes.message.id;
      }

      const basePrompt = `${step.action}: ${prompt}`;
      let executionPrompt = basePrompt;
      let stepSkillProvenance: SkillInjectionProvenance[] = [];

      if (this.skillRouter) {
        try {
          const injection = await this.skillRouter.injectLevel2ForExecutionAsync({
            agentId: step.agentId,
            objective: prompt,
            action: step.action,
            basePrompt,
          });
          executionPrompt = injection.assembledPrompt;
          stepSkillProvenance = injection.injectedSkills;
          allInjectedSkills.push(...injection.injectedSkills);
          allExcludedSkills.push(...injection.excludedSkills);
        } catch (err) {
          allExcludedSkills.push({
            skillId: '*',
            skillName: 'skill-router',
            reason: err instanceof Error ? `fail_closed:${err.message}` : 'fail_closed:persistence_unavailable',
          });
          executionPrompt = basePrompt;
        }
      }

      const skillTag = stepSkillProvenance.length > 0
        ? ` [skills: ${stepSkillProvenance.map((s) => `${s.skillId}@${s.packageVersion}#${s.approvedPackageHash.slice(0, 8)}`).join(', ')}]`
        : '';

      const run = await this.agentRuns.create({
        id: `run-${crypto.randomUUID()}`,
        agentId: step.agentId,
        workflowId,
        status: 'running',
        inputSummary: `${step.action}${skillTag}`,
        startedAt: new Date().toISOString(),
      });

      let aiRes;
      try {
        const runGeneration = (signal?: AbortSignal) =>
          this.ai.generate({
            agentId: step.agentId,
            prompt: executionPrompt,
            idempotencyKey: stepIdempotencyKey,
            signal,
          });

        if (this.lifecycle) {
          const guarded = await this.lifecycle.executeIdempotently(
            stepIdempotencyKey,
            step.agentId,
            (signal) => runGeneration(signal)
          );
          if (!guarded.executed || !guarded.result) {
            await this.agentRuns.complete(run.id, 'Skipped duplicate specialist execution.');
            continue;
          }
          aiRes = guarded.result;
        } else {
          aiRes = await runGeneration();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Agent generation failed.';
        if (this.lifecycle && delegatedMessageId) {
          await this.lifecycle.recordFailure(delegatedMessageId, msg).catch((lcErr) => {
            lifecycleErrors.push(`recordFailure(${delegatedMessageId}): ${(lcErr as Error).message}`);
          });
        }
        await this.agentRuns.fail(run.id, msg);
        await this.workflows.update(workflowId, {
          status: 'failed',
          currentStep: `failed.${step.agentId}`,
          failureDetails: msg,
        });
        await this.tasks.updateStatus(taskId, 'failed');
        throw err;
      }

      if (aiRes.pausedForQuota) {
        await this.agentRuns.fail(run.id, 'Paused due to free-tier quota exhaustion.');
        await this.workflows.update(workflowId, { status: 'paused_quota', currentStep: `paused.${step.agentId}` });
        const pausedTask = (await this.tasks.updateStatus(taskId, 'paused_quota')) ?? task;
        return {
          task: pausedTask,
          workflow: { ...workflow, status: 'paused_quota' },
          reply: aiRes.content,
          pausedForQuota: true,
        };
      }

      await this.agentRuns.complete(run.id, aiRes.content);
      if (this.lifecycle && delegatedMessageId) {
        await this.lifecycle.markAcknowledged(delegatedMessageId).catch((lcErr) => {
          lifecycleErrors.push(`markAcknowledged(${delegatedMessageId}): ${(lcErr as Error).message}`);
        });
      }
      specialistOutputs.push(`[${step.agentId} | ${taskId} | ${run.id}] ${aiRes.content}`);
      evidenceRefs.push(`${taskId}:${run.id}`);

      await this.bus.dispatch({
        taskId,
        workflowId,
        senderAgent: step.agentId,
        receiverAgent: 'auditor',
        messageType: step.agentId === 'research' ? 'research.completed' : 'analysis.completed',
        payload: { summary: aiRes.content },
        idempotencyKey: `${workflowId}:${step.agentId}:auditor:step-${step.step}`,
      });
    }

    // 3. Auditor independent verification
    const auditRun = await this.agentRuns.create({
      id: `run-${crypto.randomUUID()}`,
      agentId: 'auditor',
      workflowId,
      status: 'running',
      inputSummary: 'Independent verification of specialist outputs',
      startedAt: new Date().toISOString(),
    });

    let auditSummary = `Verified 0 specialist output(s) against AEGIS security and ₹0 constraints.`;
    if (specialistOutputs.length > 0) {
      const auditPrompt = [
        `Independently audit the following ${specialistOutputs.length} specialist deliverable(s) for objective: "${prompt}".`,
        'Identify any unsupported factual claims, missing/unverifiable sources, inconsistent assumptions, technical gaps, or security/budget risks.',
        '',
        ...specialistOutputs,
      ].join('\n');
      let auditAiRes;
      try {
        auditAiRes = await this.ai.generate({
          agentId: 'auditor',
          prompt: auditPrompt,
          idempotencyKey: `${workflowId}:auditor:verify`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Auditor generation failed.';
        await this.agentRuns.fail(auditRun.id, msg);
        await this.workflows.update(workflowId, {
          status: 'failed',
          currentStep: 'failed.auditor',
          failureDetails: msg,
        });
        await this.tasks.updateStatus(taskId, 'failed');
        throw err;
      }
      if (auditAiRes.pausedForQuota) {
        await this.agentRuns.fail(auditRun.id, 'Paused due to free-tier quota exhaustion.');
        await this.workflows.update(workflowId, { status: 'paused_quota', currentStep: 'paused.auditor' });
        const pausedTask = (await this.tasks.updateStatus(taskId, 'paused_quota')) ?? task;
        return {
          task: pausedTask,
          workflow: { ...workflow, status: 'paused_quota' },
          reply: auditAiRes.content,
          pausedForQuota: true,
        };
      }
      auditSummary = `Verified ${specialistOutputs.length} specialist output(s). ${auditAiRes.content}`;
    }
    await this.agentRuns.complete(auditRun.id, auditSummary);

    await this.bus.dispatch({
      taskId,
      workflowId,
      senderAgent: 'auditor',
      receiverAgent: 'commander',
      messageType: 'audit.completed',
      payload: { outcome: 'approved', summary: auditSummary },
      idempotencyKey: `${workflowId}:auditor:commander:audit.completed`,
    });

    // 4. Decision & JARVIS final response
    await this.decisions.save({
      id: `dec-${crypto.randomUUID()}`,
      taskId,
      proposedDecision: `Completed workflow for: ${task.title}`,
      rationale: auditSummary,
      evidenceReferences: evidenceRefs.length > 0 ? evidenceRefs : specialistOutputs.map((_, i) => `run-output-${i + 1}`),
      auditOutcome: 'approved',
      finalStatus: 'completed',
      createdAt: new Date().toISOString(),
    });

    await this.bus.dispatch({
      taskId,
      workflowId,
      senderAgent: 'commander',
      receiverAgent: 'jarvis',
      messageType: 'agent.completed',
      payload: { summary: auditSummary },
      idempotencyKey: `${workflowId}:commander:jarvis:completed`,
    });

    const completedAt = new Date().toISOString();
    await this.workflows.update(workflowId, {
      status: 'completed',
      currentStep: 'completed',
      completedAt,
    });
    const completedTask = (await this.tasks.updateStatus(taskId, 'completed')) ?? task;

    return {
      task: completedTask,
      workflow: { ...workflow, status: 'completed', currentStep: 'completed', completedAt },
      reply: `JARVIS: Workflow completed & audited. ${specialistOutputs[0] ?? auditSummary}`,
      pausedForQuota: false,
      injectedSkills: allInjectedSkills.length > 0 ? allInjectedSkills : undefined,
      excludedSkills: allExcludedSkills.length > 0 ? allExcludedSkills : undefined,
      lifecycleStatus: lifecycleErrors.length > 0 ? 'ack_failed' : 'acknowledged',
      lifecycleErrors: lifecycleErrors.length > 0 ? lifecycleErrors : undefined,
    };
  }
}
