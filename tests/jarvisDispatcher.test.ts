import { describe, expect, it, vi } from 'vitest';
import { dispatchJarvisRequest } from '../src/core/jarvisDispatcher';

describe('Week 1, Slice 2 — JARVIS -> Commander -> Specialist Orchestration', () => {
  it('returns clarification_needed without executing tools for ambiguous input', async () => {
    const reactEngine = { execute: vi.fn() };
    const orchestrator = { execute: vi.fn() };

    const res = await dispatchJarvisRequest(
      { message: 'do it' },
      { reactEngine, orchestrator },
    );

    expect(res.status).toBe('clarification_needed');
    expect(res.clarificationQuestion).toBeTruthy();
    expect(reactEngine.execute).not.toHaveBeenCalled();
    expect(orchestrator.execute).not.toHaveBeenCalled();
  });

  it('dispatches single-domain requests to the target specialist with operationId', async () => {
    const reactEngine = {
      execute: vi.fn().mockResolvedValue({
        execution: { id: 'exec-1', status: 'completed' },
        toolCalls: [],
      }),
    };
    const orchestrator = { execute: vi.fn() };

    const res = await dispatchJarvisRequest(
      { message: 'Fix the TypeScript bug in the Worker endpoint', operationId: 'op-dev-1' },
      { reactEngine, orchestrator },
    );

    expect(res.status).toBe('dispatched_specialist');
    expect(res.route.targetAgent).toBe('developer');
    expect(reactEngine.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        taskId: 'task-op-op-dev-1',
        operationId: 'op-dev-1',
        agentId: 'developer',
      }),
    );
    expect(orchestrator.execute).not.toHaveBeenCalled();
  });

  it('escalates multi-domain requests through Commander orchestrator', async () => {
    const reactEngine = { execute: vi.fn() };
    const orchestrator = {
      execute: vi.fn().mockResolvedValue({
        task: { id: 'task-swarm-1', status: 'completed' },
        messages: [],
        runs: [],
        synthesizedOutput: 'Synthesized result',
      }),
    };

    const res = await dispatchJarvisRequest(
      { message: 'Research the clinical paper, analyze the metrics, and fix the TypeScript API' },
      { reactEngine, orchestrator },
    );

    expect(res.status).toBe('dispatched_commander');
    expect(res.route.targetAgent).toBe('commander');
    expect(orchestrator.execute).toHaveBeenCalledWith(
      'Research the clinical paper, analyze the metrics, and fix the TypeScript API',
    );
    expect(reactEngine.execute).not.toHaveBeenCalled();
  });

  it('protects POST /api/jarvis/dispatch behind Worker authentication', async () => {
    const { handleRequest } = await import('../src/worker/index');
    const env = {
      ENVIRONMENT: 'development',
      MEMORY_FIRST_ENABLED: 'true',
      PROTOCOL_SIGNING_SECRET: 'test-protocol-secret-at-least-32-chars!!',
    } as never;

    const unauthRes = await handleRequest(
      new Request('http://localhost/api/jarvis/dispatch', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ message: 'Fix the TypeScript bug' }),
      }),
      env,
    );
    expect(unauthRes.status).toBe(401);
  });
});
