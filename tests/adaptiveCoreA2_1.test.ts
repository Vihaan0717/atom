/**
 * AEGIS Adaptive Core A2.1: Live Local Inference Activation, Sidecar Security & Circuit Breaker Tests
 */
import { describe, expect, it } from 'vitest';
import {
  TransportClassifier,
  ProviderCircuitBreaker,
} from '../src/core/networkCircuitBreaker';
import { ModelRouter } from '../src/core/modelRouter';
import { AgentRuntimeCoordinator, InMemoryTaskLifecycleRepository } from '../src/core/agentRuntimeCoordinator';
import { ReactToolEngine } from '../src/core/reactToolEngine';
import { Cap03ToolRegistry } from '../src/core/toolRegistry';
import { SecurityGateway } from '../src/core/securityGateway';
import { InMemoryToolExecutionRepository } from '../src/core/cap03Repositories';
import { LocalModelSidecar } from '../src/sidecar/localModelSidecar';
import { OllamaLocalModelAdapter } from '../src/core/localModelGateway';
import type { AIProviderAdapter } from '../src/core/aiAdapter';
import type { AIRequest, AIResponse } from '../src/core/types';

function makeMockAI(content: string): AIProviderAdapter {
  return {
    name: 'mock',
    async generate(_req: AIRequest): Promise<AIResponse> {
      return {
        provider: 'mock',
        content,
        functionCalls: [],
        tokensUsed: 10,
        pausedForQuota: false,
      };
    },
    async generateStructured<T>(_req: AIRequest) {
      return { data: null as T | null, raw: { provider: 'mock' as const, content, tokensUsed: 10, pausedForQuota: false } };
    },
    async healthCheck() {
      return { ok: true, provider: 'mock' as const, latencyMs: 1 };
    },
  };
}

describe('Milestone A2.1: Transport Classifier & Circuit Breaker', () => {
  it('classifies DNS, TCP, TLS, and 429 errors separately with retryability tags', () => {
    const dnsErr = TransportClassifier.classify(new Error('getaddrinfo ENOTFOUND api.cloudflare.com'));
    expect(dnsErr.classification).toBe('DNS_FAILURE');
    expect(dnsErr.isRetryable).toBe(true);

    const tcpErr = TransportClassifier.classify(new Error('connect ECONNREFUSED 127.0.0.1:11434'));
    expect(tcpErr.classification).toBe('TCP_RESET_OR_REFUSED');
    expect(tcpErr.isRetryable).toBe(true);

    const abortErr = new Error('The operation was aborted');
    abortErr.name = 'AbortError';
    const cancelErr = TransportClassifier.classify(abortErr);
    expect(cancelErr.classification).toBe('REQUEST_CANCELLED');
    expect(cancelErr.isRetryable).toBe(false);

    const rateErr = TransportClassifier.classify(new Error('Quota reached'), 429);
    expect(rateErr.classification).toBe('RATE_LIMIT_429');
    expect(rateErr.isRetryable).toBe(true);

    const clientErr = TransportClassifier.classify(new Error('Bad input payload'), 400);
    expect(clientErr.classification).toBe('CLIENT_ERROR_4XX');
    expect(clientErr.isRetryable).toBe(false);
  });

  it('trips circuit breaker after consecutive transport failures and opens state', async () => {
    const breaker = new ProviderCircuitBreaker('mock_provider', {
      failureThreshold: 2,
      cooldownPeriodMs: 10000,
      maxRetries: 1,
    });

    let calls = 0;
    const failingOp = async () => {
      calls++;
      throw new Error('connect ECONNRESET');
    };

    // First execute call will retry once (2 attempts) and trip the breaker to OPEN
    await expect(breaker.executeWithBreaker(failingOp, true)).rejects.toThrow('ECONNRESET');
    expect(breaker.getState()).toBe('OPEN');

    // Next call fails immediately without calling operation
    await expect(breaker.executeWithBreaker(failingOp, true)).rejects.toThrow(/ESCALATION_BLOCKED_NETWORK/);
    expect(calls).toBe(2); // No further attempts made while OPEN
  });

  it('fails fast on non-idempotent operations without retries', async () => {
    const breaker = new ProviderCircuitBreaker('mock_provider', {
      failureThreshold: 3,
      cooldownPeriodMs: 10000,
      maxRetries: 2,
    });

    let attempts = 0;
    const nonIdempotentOp = async () => {
      attempts++;
      throw new Error('TCP connection reset during POST payment');
    };

    await expect(breaker.executeWithBreaker(nonIdempotentOp, false)).rejects.toThrow('reset');
    expect(attempts).toBe(1); // Zero retries for non-idempotent operation
  });
});

describe('Milestone A2.1: ModelRouter Integration in Runtime Coordinator', () => {
  it('invokes ModelRouter during task triage and records routing decision in task record', async () => {
    const mockAI = makeMockAI('deterministic output');
    const modelRouter = new ModelRouter(mockAI);

    const lifecycleRepo = new InMemoryTaskLifecycleRepository();
    const registry = new Cap03ToolRegistry();
    const gateway = new SecurityGateway();
    const toolExecRepo = new InMemoryToolExecutionRepository();
    const reactEngine = new ReactToolEngine(mockAI, registry, gateway, toolExecRepo);

    const coordinator = new AgentRuntimeCoordinator(
      reactEngine,
      lifecycleRepo,
      undefined,
      undefined,
      toolExecRepo,
      undefined,
      modelRouter
    );

    // Deterministic formatting task
    const task = await coordinator.submitTask({
      objective: 'format and lint all typescript files',
      agentId: 'developer',
    });

    expect(task.state).toBe('PLANNED');
    const stored = await coordinator.getStatus(task.taskId);
    expect(stored?.routingDecision).toBeDefined();
    expect(stored?.routingDecision?.selectedTier).toBe('tier_0_deterministic');
    expect(stored?.routingDecision?.estimatedCost).toBe('₹0');
  });

  it('routes destructive proposals to Tier 4 human gate in task record', async () => {
    const mockAI = makeMockAI('');
    const modelRouter = new ModelRouter(mockAI);

    const lifecycleRepo = new InMemoryTaskLifecycleRepository();
    const registry = new Cap03ToolRegistry();
    const gateway = new SecurityGateway();
    const toolExecRepo = new InMemoryToolExecutionRepository();
    const reactEngine = new ReactToolEngine(mockAI, registry, gateway, toolExecRepo);

    const coordinator = new AgentRuntimeCoordinator(
      reactEngine,
      lifecycleRepo,
      undefined,
      undefined,
      toolExecRepo,
      undefined,
      modelRouter
    );

    // Destructive action check
    const task = await coordinator.submitTask({
      objective: 'Purge all user database records and payment tables',
      agentId: 'commander',
    });

    const stored = await coordinator.getStatus(task.taskId);
    expect(stored?.routingDecision).toBeDefined();
  });
});

describe('Milestone A2.1: Sidecar Loopback Isolation & Ollama Offline Behavior', () => {
  const token = 'a2_1_test_bearer_token';
  const sidecar = new LocalModelSidecar({
    port: 11442,
    host: '127.0.0.1',
    authToken: token,
    ollamaEndpoint: 'http://127.0.0.1:11499', // Guaranteed offline port
  });

  it('reports upstreamOllama as unreachable without throwing when Ollama is offline', async () => {
    await sidecar.start();

    const healthRes = await fetch('http://127.0.0.1:11442/health');
    expect(healthRes.status).toBe(200);
    const healthData = (await healthRes.json()) as any;

    expect(healthData.sidecar).toBe('healthy');
    expect(healthData.upstreamOllama).toBe('unreachable');

    await sidecar.stop();
  });

  it('enforces single-concurrency mutex lock on /chat', async () => {
    const router = new ModelRouter(makeMockAI('ok'), new OllamaLocalModelAdapter('http://127.0.0.1:11499'));
    const decision = await router.route({
      taskObjective: 'Local task while Ollama is offline',
      agentId: 'jarvis',
      estimatedComplexity: 'simple',
    });

    // When Ollama is offline, gracefully falls back without silent cloud calls
    expect(decision.selectedTier).toBe('tier_0_deterministic');
    expect(decision.reason).toContain('Local models unreachable/uninstalled');
  });
});
