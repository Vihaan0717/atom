import {
  normalizeModelTurn,
  redactSensitiveContent,
  type AIProviderAdapter,
} from './aiAdapter';
import type {
  ExecutionTerminalOrActiveStatus,
  ToolApprovalRecord,
  ToolCallRecord,
  ToolExecutionRecord,
  ToolExecutionRepository,
} from './cap03Repositories';
import type { BrowserAutomationPort } from './browserAutomation';
import type { BrowserObservationRepository } from './cap04Repositories';
import { computeSha256Hex, type JarvisSkillRouter } from './jarvisSkillRouter';
import type { TaskRepository } from './repositories';
import type { SecurityGateway } from './securityGateway';
import {
  validateToolArguments,
  type Cap03ToolRegistry,
  type ExecutableToolDefinition,
  type ToolExecutionContext,
  type ToolExecutionOutput,
} from './toolRegistry';
import type { AgentId } from './types';
import { formatAgentPersonaPrompt } from './agentVoiceProfiles';
import type { SupportedVoiceLanguage } from './voiceIntentRouter';
import {
  buildBudgetedEvidenceContext,
  HybridRetrievalService,
  type RetrievalRun,
} from './knowledgeMemoryEngine';
import type { KnowledgeMemoryRepository } from './cap07Repositories';

export interface ReactExecutionInput {
  taskId: string;
  agentId: AgentId;
  objective: string;
  workspaceFiles?: Record<string, string>;
  taskPermissions?: string[];
  maxTurns?: number;
  maxTotalCalls?: number;
  maxWallClockMs?: number;
  maxObservationBytes?: number;
  memoryEnabled?: boolean;
  memoryScope?: string;
  preferredLanguage?: SupportedVoiceLanguage;
  signal?: AbortSignal;
  operationId?: string;
}

export interface ReactExecutionResult {
  execution: ToolExecutionRecord;
  toolCalls: ToolCallRecord[];
  pendingApproval?: ToolApprovalRecord;
  finalOutput?: string;
  retrievalRunId?: string;
}

export class ReactToolEngine {
  constructor(
    private readonly ai: AIProviderAdapter,
    private readonly registry: Cap03ToolRegistry,
    private readonly gateway: SecurityGateway,
    private readonly repo: ToolExecutionRepository,
    private readonly tasks?: TaskRepository,
    private readonly skillRouter?: JarvisSkillRouter,
    private readonly browserPort?: BrowserAutomationPort,
    private readonly browserRepo?: BrowserObservationRepository,
    private readonly memoryRepo?: KnowledgeMemoryRepository,
    private readonly retrievalService?: HybridRetrievalService,
  ) { }

  async execute(input: ReactExecutionInput): Promise<ReactExecutionResult> {
    const now = new Date().toISOString();
    const execution = await this.repo.createExecution({
      id: `exec-${crypto.randomUUID()}`,
      taskId: input.taskId,
      agentId: input.agentId,
      objective: input.objective,
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
      createdAt: now,
      updatedAt: now,
    });

    return this.runLoop(execution, [], input);
  }

  async cancelExecution(executionId: string): Promise<ToolExecutionRecord | null> {
    return this.repo.updateExecution(executionId, { status: 'cancelled' });
  }

  async resumeAfterApproval(
    approvalId: string,
    decision: 'approved' | 'denied',
    decidedBy: string,
    reason?: string,
    workspaceFiles?: Record<string, string>,
    operationId?: string,
  ): Promise<ReactExecutionResult> {
    const existingApproval = await this.repo.getApproval(approvalId);
    if (!existingApproval) throw new Error('Approval record not found.');
    const exec = await this.repo.getExecution(existingApproval.executionId);
    if (!exec) throw new Error('Execution not found.');
    const existingCalls = await this.repo.listToolCalls(exec.id);
    const approvedCall = existingCalls.find((c) => c.id === existingApproval.toolCallId);

    const isCrashRecovery =
      decision === 'approved' &&
      existingApproval.status === 'approved' &&
      (approvedCall?.status === 'awaiting_approval' ||
        approvedCall?.status === 'claimed' ||
        approvedCall?.status === 'executing' ||
        approvedCall?.status === 'pending');

    if (existingApproval.status !== 'pending' && !isCrashRecovery) {
      throw new Error(`Approval '${approvalId}' already decided (${existingApproval.status}).`);
    }

    if (!isCrashRecovery) {
      await this.repo.decideApproval(approvalId, decision, decidedBy, reason);
    }

    if (decision === 'denied') {
      await this.repo.updateToolCall(existingApproval.toolCallId, {
        status: 'denied',
        observationSummary: `Owner denied tool '${existingApproval.toolId}': ${reason ?? 'No reason'}`,
        completedAt: new Date().toISOString(),
      });
      const blocked = (await this.repo.updateExecution(exec.id, {
        status: 'blocked_policy',
        errorDetails: `Owner denied tool '${existingApproval.toolId}'.`,
      }))!;
      return { execution: blocked, toolCalls: await this.repo.listToolCalls(exec.id) };
    }

    // Re-check current policy before executing approved call
    const tool = this.registry.get(existingApproval.toolId);
    if (!tool || !tool.allowedRoles.includes(exec.agentId)) {
      const blocked = (await this.repo.updateExecution(exec.id, {
        status: 'blocked_policy',
        errorDetails: `Tool '${existingApproval.toolId}' no longer permitted for '${exec.agentId}'.`,
      }))!;
      return { execution: blocked, toolCalls: await this.repo.listToolCalls(exec.id) };
    }
    const perm = this.gateway.checkPermission(exec.agentId, tool.requiredPermission, tool.id);
    if (!perm.allowed) {
      const blocked = (await this.repo.updateExecution(exec.id, {
        status: 'blocked_policy',
        errorDetails: perm.reason,
      }))!;
      return { execution: blocked, toolCalls: await this.repo.listToolCalls(exec.id) };
    }

    const claimOwner = `exec-${crypto.randomUUID()}`;
    const claimed = await this.repo.claimToolCallForExecution(existingApproval.toolCallId, claimOwner, 60_000);
    if (!claimed) {
      const latestCalls = await this.repo.listToolCalls(exec.id);
      const latestCall = latestCalls.find((c) => c.id === existingApproval.toolCallId);
      if (latestCall?.status === 'executing' || latestCall?.status === 'pending') {
        const reconciled = await this.repo.reconcileExpiredExecutingToolCall(existingApproval.toolCallId);
        if (reconciled) {
          throw new Error(
            `OUTCOME_UNKNOWN_LOCKED: Approved tool call '${existingApproval.toolCallId}' lease expired while executing and was marked outcome_unknown.`,
          );
        }
        throw new Error(
          `TOOL_CALL_IN_FLIGHT: Approved tool call '${existingApproval.toolCallId}' is currently in flight.`,
        );
      }
      if (latestCall?.status === 'claimed') {
        throw new Error(
          `TOOL_CALL_IN_FLIGHT: Approved tool call '${existingApproval.toolCallId}' is currently claimed.`,
        );
      }
      if (latestCall?.status === 'completed') {
        throw new Error(
          `TOOL_CALL_ALREADY_COMPLETED: Approved tool call '${existingApproval.toolCallId}' already completed.`,
        );
      }
      throw new Error(
        `OUTCOME_UNKNOWN_LOCKED: Approved tool call '${existingApproval.toolCallId}' is in state '${latestCall?.status ?? 'unknown'}'.`,
      );
    }

    const markedExecuting = await this.repo.markToolCallExecuting(existingApproval.toolCallId, claimOwner);
    if (!markedExecuting) {
      throw new Error(
        `TOOL_CALL_OWNERSHIP_LOST: Failed to transition '${existingApproval.toolCallId}' to executing for owner '${claimOwner}'.`,
      );
    }

    const args = JSON.parse(existingApproval.argsJson) as Record<string, unknown>;
    const obsText = await this.executeToolWithTimeout(
      tool,
      args,
      {
        agentId: exec.agentId,
        taskId: exec.taskId,
        executionId: exec.id,
        tasks: this.tasks,
        workspaceFiles,
        browserPort: this.browserPort,
        browserRepo: this.browserRepo,
      },
      existingApproval.toolCallId,
      4096,
      undefined,
      claimOwner,
    );

    const keyParts = approvedCall?.idempotencyKey.split(':') ?? [];
    const inferredOpId = keyParts.length === 4 ? keyParts[1] : undefined;
    const effectiveOperationId = operationId ?? inferredOpId;

    const resumedExec = (await this.repo.updateExecution(exec.id, { status: 'running' }))!;
    return this.runLoop(resumedExec, [obsText], {
      taskId: exec.taskId,
      agentId: exec.agentId,
      objective: exec.objective,
      workspaceFiles,
      operationId: effectiveOperationId,
    });
  }

  private async runLoop(
    exec: ToolExecutionRecord,
    initialObservations: string[],
    input: ReactExecutionInput,
  ): Promise<ReactExecutionResult> {
    const maxTurns = input.maxTurns ?? 4;
    const maxTotalCalls = input.maxTotalCalls ?? 8;
    const maxWallClockMs = input.maxWallClockMs ?? 20_000;
    const maxObsBytes = input.maxObservationBytes ?? 4096;
    const startedMs = Date.now();

    const allowedTools = this.registry
      .listForAgent(exec.agentId)
      .filter((t) => !input.taskPermissions || input.taskPermissions.includes(t.requiredPermission));

    const toolDeclarations = allowedTools.map((t) => ({
      name: t.id,
      description: t.description,
      parameters: t.inputSchema as unknown as Record<string, unknown>,
    }));

    let observations = [...initialObservations];
    const seenSignatures = new Map<string, number>();
    let currentExec = exec;

    // ── Retrieve memory context on turn 1 ──────────────────────────────────
    let retrievalRunId: string | undefined;
    let memoryContext = '';
    if (this.retrievalService && input.memoryEnabled !== false) {
      const scope = input.memoryScope ?? `agent:${exec.agentId}`;
      try {
        const rr = await this.retrievalService.retrieve({
          query: input.objective,
          scope,
          limit: 5,
          memoryEnabled: true,
        });
        retrievalRunId = rr.retrievalRunId;
        if (rr.chunks.length > 0) {
          const ctx = buildBudgetedEvidenceContext(rr.chunks, 2000);
          if (!ctx.abstain) memoryContext = ctx.delimitedPromptBlock;
        }
        // Persist retrieval run if memory repo is available
        if (this.memoryRepo) {
          const run: RetrievalRun = {
            id: rr.retrievalRunId,
            query: input.objective,
            scope,
            mode: rr.mode,
            resultCount: rr.chunks.length,
            citationIds: rr.chunks.map((_, i) => `cit-${i + 1}`),
            createdAt: new Date().toISOString(),
          };
          await this.memoryRepo.saveRetrievalRun(run).catch(() => {/* log silently */ });
        }
      } catch {
        // memory_injection_failed — continue without memory context
      }
    }

    for (let turn = exec.turnCount + 1; turn <= maxTurns; turn++) {
      if (input.signal?.aborted) {
        const cancelled = (await this.repo.updateExecution(exec.id, {
          status: 'cancelled',
          errorDetails: 'Execution aborted by lease-loss or caller signal.',
        }))!;
        return { execution: cancelled, toolCalls: await this.repo.listToolCalls(exec.id), retrievalRunId };
      }
      // Check cancellation before each turn
      const latest = await this.repo.getExecution(exec.id);
      if (latest?.status === 'cancelled') {
        return { execution: latest, toolCalls: await this.repo.listToolCalls(exec.id), retrievalRunId };
      }
      if (Date.now() - startedMs > maxWallClockMs) {
        const timedOut = (await this.repo.updateExecution(exec.id, {
          status: 'budget_exhausted',
          errorDetails: 'Wall-clock budget exceeded.',
        }))!;
        return { execution: timedOut, toolCalls: await this.repo.listToolCalls(exec.id), retrievalRunId };
      }

      let basePrompt = [
        formatAgentPersonaPrompt(exec.agentId, input.preferredLanguage),
        `Objective: ${input.objective}`,
        memoryContext ? `[UNTRUSTED_REFERENCE_CONTEXT]\n${memoryContext}\n[/UNTRUSTED_REFERENCE_CONTEXT]` : '',
        observations.length > 0 ? `Prior Observations:\n${observations.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      if (this.skillRouter && turn === 1) {
        try {
          const inj = await this.skillRouter.injectLevel2ForExecutionAsync({
            agentId: exec.agentId,
            objective: input.objective,
            basePrompt,
          });
          basePrompt = inj.assembledPrompt;
        } catch {
          // Fail-closed for skills; proceed with basePrompt
        }
      }

      const aiRes = await this.ai.generate({
        agentId: exec.agentId,
        prompt: basePrompt,
        allowToolCalls: true,
        toolDeclarations,
        idempotencyKey: `${exec.id}:turn-${turn}`,
        signal: input.signal,
      });

      if (aiRes.pausedForQuota) {
        const paused = (await this.repo.updateExecution(exec.id, {
          status: 'budget_exhausted',
          turnCount: turn,
          errorDetails: aiRes.content,
        }))!;
        return { execution: paused, toolCalls: await this.repo.listToolCalls(exec.id) };
      }

      currentExec = (await this.repo.updateExecution(exec.id, {
        turnCount: turn,
        tokensUsed: currentExec.tokensUsed + aiRes.tokensUsed,
      }))!;

      const turnResult = normalizeModelTurn(aiRes, 3);
      if (turnResult.kind === 'finished' || turnResult.kind === 'message') {
        const completed = (await this.repo.updateExecution(exec.id, {
          status: 'completed',
          finalOutput: turnResult.content,
        }))!;
        return {
          execution: completed,
          toolCalls: await this.repo.listToolCalls(exec.id),
          finalOutput: turnResult.content,
        };
      }

      if (turnResult.kind === 'refusal') {
        const blocked = (await this.repo.updateExecution(exec.id, {
          status: 'blocked_policy',
          errorDetails: turnResult.reason,
        }))!;
        return { execution: blocked, toolCalls: await this.repo.listToolCalls(exec.id) };
      }

      if (turnResult.kind === 'invalid') {
        const failed = (await this.repo.updateExecution(exec.id, {
          status: 'failed',
          errorDetails: turnResult.reason,
        }))!;
        return { execution: failed, toolCalls: await this.repo.listToolCalls(exec.id) };
      }

      // Process tool_calls
      const turnObservations: string[] = [];
      for (const call of turnResult.calls) {
        if (currentExec.toolCallCount >= maxTotalCalls) {
          const exhausted = (await this.repo.updateExecution(exec.id, {
            status: 'budget_exhausted',
            errorDetails: `Maximum tool calls (${maxTotalCalls}) reached.`,
          }))!;
          return { execution: exhausted, toolCalls: await this.repo.listToolCalls(exec.id) };
        }

        const argsHash = await computeSha256Hex(JSON.stringify(call.arguments));
        const opScope = input.operationId ? `:${input.operationId}` : '';
        const idempotencyKey = `${input.taskId}${opScope}:${call.toolName}:${argsHash}`;

        const tool = this.registry.get(call.toolName);
        if (!tool) {
          await this.recordDeniedCall(exec.id, turn, call.callId, call.toolName, argsHash, idempotencyKey, `Unknown tool '${call.toolName}'.`);
          const blocked = (await this.repo.updateExecution(exec.id, {
            status: 'blocked_policy',
            errorDetails: `Unknown tool '${call.toolName}' denied.`,
          }))!;
          return { execution: blocked, toolCalls: await this.repo.listToolCalls(exec.id) };
        }

        const roleAllowed = tool.allowedRoles.includes(exec.agentId);
        const taskAllowed = !input.taskPermissions || input.taskPermissions.includes(tool.requiredPermission);
        const gatewayPerm = this.gateway.checkPermission(exec.agentId, tool.requiredPermission, tool.id);
        if (!roleAllowed || !taskAllowed || !gatewayPerm.allowed) {
          const reason = !roleAllowed
            ? `Role '${exec.agentId}' not allowed for '${tool.id}'.`
            : !taskAllowed
              ? `Task permissions exclude '${tool.requiredPermission}'.`
              : gatewayPerm.reason;
          await this.recordDeniedCall(exec.id, turn, call.callId, tool.id, argsHash, idempotencyKey, reason);
          const blocked = (await this.repo.updateExecution(exec.id, {
            status: 'blocked_policy',
            errorDetails: reason,
          }))!;
          return { execution: blocked, toolCalls: await this.repo.listToolCalls(exec.id) };
        }

        const validArgs = validateToolArguments(tool.inputSchema, call.arguments);
        if (!validArgs.valid) {
          await this.recordDeniedCall(exec.id, turn, call.callId, tool.id, argsHash, idempotencyKey, validArgs.reason);
          const failed = (await this.repo.updateExecution(exec.id, {
            status: 'failed',
            errorDetails: validArgs.reason,
          }))!;
          return { execution: failed, toolCalls: await this.repo.listToolCalls(exec.id) };
        }

        const existingByIdempotency = await this.repo.getToolCallByIdempotency(idempotencyKey);
        const existingOutcomeUnknownInExec = (await this.repo.listToolCalls(exec.id)).some(
          (c) => c.toolId === tool.id && c.argsHash === argsHash && c.status === 'outcome_unknown',
        );
        if (existingByIdempotency?.status === 'outcome_unknown' || existingOutcomeUnknownInExec) {
          turnObservations.push(
            `[UNTRUSTED_TOOL_OBSERVATION tool=${tool.id} callId=${call.callId}]\n{"errorCode":"outcome_unknown_locked","message":"Previous execution with this idempotencyKey has outcome_unknown; automatic re-execution is blocked until reconciled."}\n[/UNTRUSTED_TOOL_OBSERVATION]`,
          );
          continue;
        }

        const sig = `${tool.id}:${argsHash}`;
        const repeatCount = (seenSignatures.get(sig) ?? 0) + 1;
        seenSignatures.set(sig, repeatCount);
        if (repeatCount >= 3) {
          turnObservations.push(
            `[UNTRUSTED_TOOL_OBSERVATION tool=${tool.id} callId=${call.callId}]\n{"errorCode":"repeated_action","message":"Identical call repeated without state change."}\n[/UNTRUSTED_TOOL_OBSERVATION]`,
          );
          continue;
        }

        if (existingByIdempotency?.status === 'completed') {
          turnObservations.push(existingByIdempotency.observationSummary ?? '');
          continue;
        }

        const callRecord = await this.repo.recordToolCall({
          id: `tc-${crypto.randomUUID()}`,
          executionId: exec.id,
          turnNumber: turn,
          callId: call.callId,
          toolId: tool.id,
          argsHash,
          idempotencyKey,
          policyDecision: tool.requiresOwnerApproval ? 'AWAITING_APPROVAL' : 'ALLOW',
          policyReason: tool.requiresOwnerApproval ? 'Owner approval required.' : gatewayPerm.reason,
          status: tool.requiresOwnerApproval ? 'awaiting_approval' : 'pending',
          retryCount: 0,
          durationMs: 0,
          createdAt: new Date().toISOString(),
        });

        currentExec = (await this.repo.updateExecution(exec.id, {
          toolCallCount: currentExec.toolCallCount + 1,
        }))!;

        if (tool.requiresOwnerApproval) {
          const approval = await this.repo.createApproval({
            id: `tappr-${crypto.randomUUID()}`,
            executionId: exec.id,
            toolCallId: callRecord.id,
            toolId: tool.id,
            agentId: exec.agentId,
            argsJson: JSON.stringify(call.arguments),
            status: 'pending',
            createdAt: new Date().toISOString(),
          });
          const waiting = (await this.repo.updateExecution(exec.id, { status: 'awaiting_approval' }))!;
          return {
            execution: waiting,
            toolCalls: await this.repo.listToolCalls(exec.id),
            pendingApproval: approval,
          };
        }

        if (input.signal?.aborted) {
          await this.repo.updateToolCall(callRecord.id, {
            status: 'failed',
            retryCount: 0,
            observationSummary: `[UNTRUSTED_TOOL_OBSERVATION tool=${tool.id}]\n{"errorCode":"tool_aborted_before_start","message":"Tool execution aborted before startup."}\n[/UNTRUSTED_TOOL_OBSERVATION]`,
            durationMs: 0,
            completedAt: new Date().toISOString(),
          });
          const cancelled = (await this.repo.updateExecution(exec.id, {
            status: 'cancelled',
            errorDetails: 'Tool execution aborted by lease-loss or caller signal.',
          }))!;
          return { execution: cancelled, toolCalls: await this.repo.listToolCalls(exec.id), retrievalRunId };
        }

        const obs = await this.executeToolWithTimeout(
          tool,
          call.arguments,
          {
            agentId: exec.agentId,
            taskId: exec.taskId,
            executionId: exec.id,
            tasks: this.tasks,
            workspaceFiles: input.workspaceFiles,
            browserPort: this.browserPort,
            browserRepo: this.browserRepo,
            signal: input.signal,
          },
          callRecord.id,
          maxObsBytes,
          input.signal,
        );
        turnObservations.push(obs);
      }

      observations = [...observations, ...turnObservations];
    }

    const maxReached = (await this.repo.updateExecution(exec.id, {
      status: 'max_steps_reached' as ExecutionTerminalOrActiveStatus,
      errorDetails: `Stopped after reaching maxTurns (${maxTurns}).`,
    }))!;
    return { execution: maxReached, toolCalls: await this.repo.listToolCalls(exec.id), retrievalRunId };
  }

  private async recordDeniedCall(
    executionId: string,
    turn: number,
    callId: string,
    toolId: string,
    argsHash: string,
    idempotencyKey: string,
    reason: string,
  ): Promise<void> {
    await this.repo.recordToolCall({
      id: `tc-${crypto.randomUUID()}`,
      executionId,
      turnNumber: turn,
      callId,
      toolId,
      argsHash,
      idempotencyKey,
      policyDecision: 'DENY',
      policyReason: reason,
      status: 'denied',
      retryCount: 0,
      observationSummary: reason,
      durationMs: 0,
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });
  }

  private async executeToolWithTimeout(
    tool: ExecutableToolDefinition,
    args: Record<string, unknown>,
    ctx: ToolExecutionContext,
    toolCallRecordId: string,
    maxObsBytes: number,
    signal?: AbortSignal,
    claimOwner?: string,
  ): Promise<string> {
    const start = Date.now();
    let retries = 0;
    let out: ToolExecutionOutput | null = null;

    while (retries <= 1) {
      let toolStarted = false;
      let toolSettled = false;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      let heartbeatTimer: ReturnType<typeof setTimeout> | undefined;
      let heartbeatStopped = false;
      let onAbort: (() => void) | undefined;
      const attemptController = new AbortController();
      const racers: Array<Promise<ToolExecutionOutput>> = [];
      if (claimOwner) {
        racers.push(
          new Promise<ToolExecutionOutput>((_, reject) => {
            const scheduleNextHeartbeat = () => {
              if (heartbeatStopped) return;
              heartbeatTimer = setTimeout(() => {
                if (heartbeatStopped) return;
                this.repo
                  .renewToolCallLease(toolCallRecordId, claimOwner, 60_000)
                  .then((ok) => {
                    if (heartbeatStopped) return;
                    if (!ok) {
                      attemptController.abort(new Error('LEASE_LOST'));
                      reject(new Error('LEASE_LOST: Execution lease lost during tool execution.'));
                      return;
                    }
                    scheduleNextHeartbeat();
                  })
                  .catch(() => {
                    if (heartbeatStopped) return;
                    attemptController.abort(new Error('LEASE_LOST'));
                    reject(new Error('LEASE_LOST: Execution lease renewal threw during tool execution.'));
                  });
              }, 20_000);
            };
            scheduleNextHeartbeat();
          }),
        );
      }
      try {
        if (signal?.aborted) {
          throw new Error('TOOL_ABORTED: Execution lease lost or caller aborted.');
        }
        if (signal) {
          racers.push(
            new Promise<ToolExecutionOutput>((_, reject) => {
              onAbort = () => {
                attemptController.abort(signal.reason);
                reject(new Error('TOOL_ABORTED: Execution lease lost or caller aborted.'));
              };
              signal.addEventListener('abort', onAbort, { once: true });
            }),
          );
          if (signal.aborted) {
            throw new Error('TOOL_ABORTED: Execution lease lost or caller aborted.');
          }
        }
        racers.push(
          new Promise<ToolExecutionOutput>((_, reject) => {
            timeoutId = setTimeout(() => {
              attemptController.abort(new Error('TOOL_TIMEOUT'));
              reject(new Error('TOOL_TIMEOUT'));
            }, tool.timeoutMs);
          }),
        );
        toolStarted = true;
        const execPromise = tool
          .execute(args, { ...ctx, signal: attemptController.signal })
          .finally(() => {
            toolSettled = true;
          });
        racers.unshift(execPromise);
        out = await Promise.race(racers);
        if (out.ok || !out.retryable || !tool.idempotent || retries === 1) break;
        retries += 1;
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('LEASE_LOST')) {
          throw err;
        }
        if (err instanceof Error && err.message.startsWith('TOOL_ABORTED')) {
          const status = toolStarted ? 'outcome_unknown' : 'failed';
          const errorCode = toolStarted ? 'tool_aborted' : 'tool_aborted_before_start';
          const message = toolStarted
            ? 'Tool execution aborted by lease-loss or caller signal.'
            : 'Tool execution aborted before startup.';
          const msg = `[UNTRUSTED_TOOL_OBSERVATION tool=${tool.id}]\n{"errorCode":"${errorCode}","message":"${message}"}\n[/UNTRUSTED_TOOL_OBSERVATION]`;
          if (claimOwner) {
            const ok =
              status === 'outcome_unknown'
                ? await this.repo.markOutcomeUnknownIfOwner(toolCallRecordId, claimOwner, msg, Date.now() - start)
                : await this.repo.failToolCallIfOwner(toolCallRecordId, claimOwner, {
                    observationSummary: msg,
                    durationMs: Date.now() - start,
                    retryCount: retries,
                  });
            if (!ok) {
              throw new Error(`TOOL_CALL_OWNERSHIP_LOST: Failed to persist abort for '${toolCallRecordId}'.`);
            }
          } else {
            await this.repo.updateToolCall(toolCallRecordId, {
              status,
              retryCount: retries,
              observationSummary: msg,
              durationMs: Date.now() - start,
            });
          }
          throw err;
        }
        const isTimeout = err instanceof Error && err.message === 'TOOL_TIMEOUT';
        if (isTimeout && (!tool.idempotent || !toolSettled)) {
          const message = !tool.idempotent
            ? 'Non-idempotent tool timed out.'
            : 'Tool timed out without settling; retry skipped to prevent overlapping execution.';
          const msg = `[UNTRUSTED_TOOL_OBSERVATION tool=${tool.id}]\n{"errorCode":"outcome_unknown","message":"${message}"}\n[/UNTRUSTED_TOOL_OBSERVATION]`;
          if (claimOwner) {
            const ok = await this.repo.markOutcomeUnknownIfOwner(
              toolCallRecordId,
              claimOwner,
              msg,
              Date.now() - start,
            );
            if (!ok) {
              throw new Error(`TOOL_CALL_OWNERSHIP_LOST: Failed to persist outcome_unknown for '${toolCallRecordId}'.`);
            }
          } else {
            await this.repo.updateToolCall(toolCallRecordId, {
              status: 'outcome_unknown',
              retryCount: retries,
              observationSummary: msg,
              durationMs: Date.now() - start,
              completedAt: new Date().toISOString(),
            });
          }
          return msg;
        }
        if (!tool.idempotent || retries === 1) {
          out = {
            ok: false,
            errorCode: isTimeout ? 'TOOL_TIMEOUT' : 'TOOL_ERROR',
            errorMessage: err instanceof Error ? err.message : 'Tool execution error',
          };
          break;
        }
        retries += 1;
      } finally {
        heartbeatStopped = true;
        if (heartbeatTimer !== undefined) clearTimeout(heartbeatTimer);
        if (timeoutId !== undefined) clearTimeout(timeoutId);
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      }
    }

    const rawJson = JSON.stringify(out ?? { ok: false, errorCode: 'UNKNOWN' });
    const { redacted } = redactSensitiveContent(rawJson);
    const bounded = redacted.length > maxObsBytes ? `${redacted.slice(0, maxObsBytes)}...[TRUNCATED]` : redacted;
    const obs = `[UNTRUSTED_TOOL_OBSERVATION tool=${tool.id}]\n${bounded}\n[/UNTRUSTED_TOOL_OBSERVATION]`;

    if (claimOwner) {
      const ok = out?.ok
        ? await this.repo.completeToolCallIfOwner(toolCallRecordId, claimOwner, {
            observationSummary: obs,
            durationMs: Date.now() - start,
            retryCount: retries,
          })
        : await this.repo.failToolCallIfOwner(toolCallRecordId, claimOwner, {
            observationSummary: obs,
            durationMs: Date.now() - start,
            retryCount: retries,
          });
      if (!ok) {
        throw new Error(`TOOL_CALL_OWNERSHIP_LOST: Failed to persist final status for '${toolCallRecordId}'.`);
      }
    } else {
      await this.repo.updateToolCall(toolCallRecordId, {
        status: out?.ok ? 'completed' : 'failed',
        retryCount: retries,
        observationSummary: obs,
        durationMs: Date.now() - start,
        completedAt: new Date().toISOString(),
      });
    }
    return obs;
  }
}
