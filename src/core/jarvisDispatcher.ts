import { routeIntent, type IntentRouteResult, type IntentRoutingContext } from './intentRouter';
import type { ReactExecutionInput, ReactExecutionResult } from './reactToolEngine';
import type { SwarmExecutionResult } from './swarmOrchestrator';
import type { AgentId } from './types';

export interface JarvisDispatchInput {
  message: string;
  taskId?: string;
  operationId?: string;
  context?: IntentRoutingContext;
}

export interface JarvisDispatchDeps {
  reactEngine: {
    execute(input: ReactExecutionInput): Promise<ReactExecutionResult>;
  };
  orchestrator: {
    execute(objective: string, explicitAgents?: AgentId[]): Promise<SwarmExecutionResult>;
  };
}

export interface JarvisDispatchResult {
  status: 'clarification_needed' | 'dispatched_specialist' | 'dispatched_commander';
  route: IntentRouteResult;
  clarificationQuestion?: string;
  execution?: ReactExecutionResult;
  swarm?: SwarmExecutionResult;
}

/**
 * Coordinates JARVIS -> Commander -> Specialist execution from a natural-language
 * user request while preserving intent clarification and operationId boundaries.
 */
export async function dispatchJarvisRequest(
  input: JarvisDispatchInput,
  deps: JarvisDispatchDeps,
): Promise<JarvisDispatchResult> {
  const route = routeIntent(input.message, input.context);

  if (route.needsClarification) {
    return {
      status: 'clarification_needed',
      route,
      clarificationQuestion: route.clarificationQuestion,
    };
  }

  if (route.requiresCommander) {
    const swarm = await deps.orchestrator.execute(input.message);
    return {
      status: 'dispatched_commander',
      route,
      swarm,
    };
  }

  const taskId =
    input.taskId ??
    (input.operationId ? `task-op-${input.operationId}` : `task-${crypto.randomUUID()}`);

  const execution = await deps.reactEngine.execute({
    taskId,
    operationId: input.operationId,
    agentId: route.targetAgent,
    objective: input.message,
    memoryEnabled: true,
    memoryScope: `agent:${route.targetAgent}`,
  });

  return {
    status: 'dispatched_specialist',
    route,
    execution,
  };
}
