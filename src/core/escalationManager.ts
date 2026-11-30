export interface EscalationHandoffPackage {
  escalationId: string;
  sourceTier: string;
  targetTier: string;
  reason:
    | 'capability_exceeded'
    | 'repeated_failure'
    | 'malformed_tool_call'
    | 'security_boundary'
    | 'resource_budget_exhausted'
    | 'human_approval_required';
  taskObjective: string;
  acceptanceCriteria: string[];
  checkpointDetails: {
    taskId: string;
    executionId?: string;
    turnCount: number;
    tokensUsed: number;
    gitCheckpoint: string;
  };
  attemptedTrace: {
    lastObservations: string[];
    errorSummary?: string;
  };
  unresolvedQuestions: string[];
  forbiddenActions: string[];
  createdAt: string;
}

export class EscalationManager {
  static createHandoff(params: {
    taskId: string;
    executionId?: string;
    sourceTier: string;
    targetTier: string;
    reason: EscalationHandoffPackage['reason'];
    objective: string;
    acceptanceCriteria?: string[];
    turnCount?: number;
    tokensUsed?: number;
    gitCheckpoint?: string;
    lastObservations?: string[];
    errorSummary?: string;
    unresolvedQuestions?: string[];
    forbiddenActions?: string[];
  }): EscalationHandoffPackage {
    return {
      escalationId: `esc-${crypto.randomUUID()}`,
      sourceTier: params.sourceTier,
      targetTier: params.targetTier,
      reason: params.reason,
      taskObjective: params.objective,
      acceptanceCriteria: params.acceptanceCriteria ?? ['Resolve task objective without policy violation'],
      checkpointDetails: {
        taskId: params.taskId,
        executionId: params.executionId,
        turnCount: params.turnCount ?? 0,
        tokensUsed: params.tokensUsed ?? 0,
        gitCheckpoint: params.gitCheckpoint ?? 'HEAD',
      },
      attemptedTrace: {
        lastObservations: params.lastObservations ?? [],
        errorSummary: params.errorSummary,
      },
      unresolvedQuestions: params.unresolvedQuestions ?? ['Requires escalated model reasoning or owner approval'],
      forbiddenActions: params.forbiddenActions ?? [
        'security:modify_policy',
        'secrets:read_raw',
        'finance:payment',
      ],
      createdAt: new Date().toISOString(),
    };
  }
}
