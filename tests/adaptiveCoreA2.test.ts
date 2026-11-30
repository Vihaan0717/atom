/**
 * Milestone A2: Local Model Gateway, Hardware-Aware Routing & Escalation Tests
 */
import { describe, expect, it } from 'vitest';
import { ModelRouter, type RoutingContext } from '../src/core/modelRouter';
import { EscalationManager } from '../src/core/escalationManager';
import { ModelCapabilityRegistry } from '../src/core/modelCapabilityRegistry';
import { OllamaLocalModelAdapter } from '../src/core/localModelGateway';
import { LocalModelSidecar } from '../src/sidecar/localModelSidecar';
import type { AIProviderAdapter } from '../src/core/aiAdapter';
import type { AIRequest, AIResponse } from '../src/core/types';

function makeMockAI(name: 'mock' | 'gemini', content: string): AIProviderAdapter {
  return {
    name,
    async generate(_req: AIRequest): Promise<AIResponse> {
      return {
        provider: name,
        content,
        functionCalls: [],
        tokensUsed: 10,
        pausedForQuota: false,
      };
    },
    async generateStructured<T>(_req: AIRequest) {
      return { data: null as T | null, raw: { provider: name, content, tokensUsed: 10, pausedForQuota: false } };
    },
    async healthCheck() {
      return { ok: true, provider: name, latencyMs: 1 };
    },
  };
}

describe('Milestone A2: Hardware-Aware Capability Registry & Candidate Filtering', () => {
  it('registers models and assesses safe host resource envelope', () => {
    const registry = new ModelCapabilityRegistry({
      totalRamBytes: 16 * 1024 * 1024 * 1024,
      maxSafeModelRamBytes: 4.5 * 1024 * 1024 * 1024,
    });

    const host = registry.getHostProfile();
    expect(host.cpuCores).toBe(8);
    expect(host.maxConcurrentGenerations).toBe(1);

    // Qwen3 1.7B fits safely
    const qwen3Eval = registry.evaluateModelAvailability('qwen3:1.7b');
    expect(qwen3Eval.status).toBe('installed_and_ready');

    // Qwen2.5-Coder 1.5B fits safely
    const qwen15Eval = registry.evaluateModelAvailability('qwen2.5-coder:1.5b');
    expect(qwen15Eval.status).toBe('installed_and_ready');

    // Register large 14B model that exceeds safe limit
    registry.registerModel({
      provider: 'ollama',
      modelId: 'qwen2.5-coder:14b',
      contextWindow: 32768,
      supportsToolCalling: true,
      supportsJsonSchema: true,
      supportsVision: false,
      supportedLanguages: ['en'],
      capabilities: ['coding', 'reasoning'],
      estimatedRamBytes: 9.5 * 1024 * 1024 * 1024, // 9.5 GB
      tier: 'tier_2_strong_local',
    });

    const qwen14Eval = registry.evaluateModelAvailability('qwen2.5-coder:14b');
    expect(qwen14Eval.status).toBe('insufficient_resources');
    expect(qwen14Eval.reason).toContain('exceeding safe host limit');
  });

  it('selects best candidate for Tier 1 matching required capabilities', () => {
    const registry = new ModelCapabilityRegistry();
    const candidate = registry.findBestCandidate('tier_1_local_slm', ['reasoning', 'conversation']);
    expect(candidate).toBeDefined();
    expect(candidate?.modelId).toBe('qwen3:1.7b');
  });
});

describe('Milestone A2: Adaptive Multi-Tier Model Router', () => {
  const deterministic = makeMockAI('mock', 'deterministic output');

  it('A2-01: routes formatting and linting directly to Tier 0 without LLM calls', async () => {
    const router = new ModelRouter(deterministic);
    const decision = await router.route({
      taskObjective: 'format and lint typescript files in src/',
      agentId: 'developer',
    });

    expect(decision.selectedTier).toBe('tier_0_deterministic');
    expect(decision.requiresOwnerApproval).toBe(false);
    expect(decision.estimatedCost).toBe('₹0');
  });

  it('A2-02: routes destructive or financial proposals strictly to Tier 4 human owner', async () => {
    const router = new ModelRouter(deterministic);

    const financialDecision = await router.route({
      taskObjective: 'Execute UPI payment of ₹500',
      agentId: 'analyst',
      financialOrPaymentAction: true,
    });
    expect(financialDecision.selectedTier).toBe('tier_4_owner_human');
    expect(financialDecision.requiresOwnerApproval).toBe(true);

    const destructiveDecision = await router.route({
      taskObjective: 'Purge all production records',
      agentId: 'commander',
      destructiveActionProposed: true,
    });
    expect(destructiveDecision.selectedTier).toBe('tier_4_owner_human');
    expect(destructiveDecision.requiresOwnerApproval).toBe(true);
  });

  it('A2-03: routes routine task to Tier 1 when SLM is installed and healthy', async () => {
    const mockOllama = new OllamaLocalModelAdapter();
    mockOllama.healthCheck = async () => ({ ok: true, provider: 'mock', latencyMs: 5 });
    mockOllama.listInstalledModels = async () => ['qwen2.5-coder:1.5b'];

    const router = new ModelRouter(deterministic, mockOllama);
    const decision = await router.route({
      taskObjective: 'Summarize the status of task 42',
      agentId: 'jarvis',
      estimatedComplexity: 'simple',
    });

    expect(decision.selectedTier).toBe('tier_1_local_slm');
    expect(decision.modelId).toBe('qwen2.5-coder:1.5b');
    expect(decision.requiresOwnerApproval).toBe(false);
  });

  it('A2-04: routes complex task to Tier 2 when installed and healthy', async () => {
    const mockOllama = new OllamaLocalModelAdapter();
    mockOllama.healthCheck = async () => ({ ok: true, provider: 'mock', latencyMs: 8 });
    mockOllama.listInstalledModels = async () => ['qwen2.5-coder:7b'];

    const router = new ModelRouter(deterministic, mockOllama);
    const decision = await router.route({
      taskObjective: 'Refactor async execution pipeline with deadlock prevention',
      agentId: 'developer',
      estimatedComplexity: 'complex',
      requiredCapabilities: ['coding'],
    });

    expect(decision.selectedTier).toBe('tier_2_strong_local');
    expect(decision.modelId).toBe('qwen2.5-coder:7b');
  });

  it('A2-05: handles Tier 2 unavailable by recording tier_unavailable and escalating to Tier 4 when cloud disabled', async () => {
    const mockOllama = new OllamaLocalModelAdapter();
    mockOllama.healthCheck = async () => ({ ok: true, provider: 'mock', latencyMs: 5 });
    mockOllama.listInstalledModels = async () => ['qwen2.5-coder:1.5b']; // Tier 2 not installed

    const router = new ModelRouter(deterministic, mockOllama, undefined, false);
    const decision = await router.route({
      taskObjective: 'Complex architectural re-engineering',
      agentId: 'developer',
      estimatedComplexity: 'complex',
    });

    expect(decision.selectedTier).toBe('tier_4_owner_human');
    expect(decision.requiresOwnerApproval).toBe(true);
    const t2Eval = decision.candidateTiersEvaluated.find((t) => t.tier === 'tier_2_strong_local');
    expect(t2Eval?.available).toBe(false);
    expect(t2Eval?.rejectReason).toContain('tier_unavailable');
  });

  it('A2-06: escalates to Tier 3 when Tier 2 missing and cloud is explicitly authorized', async () => {
    const mockOllama = new OllamaLocalModelAdapter();
    mockOllama.healthCheck = async () => ({ ok: true, provider: 'mock', latencyMs: 5 });
    mockOllama.listInstalledModels = async () => [];

    const cloudAdapter = makeMockAI('gemini', 'cloud response');
    const router = new ModelRouter(deterministic, mockOllama, cloudAdapter, true);

    const decision = await router.route({
      taskObjective: 'Complex research synthesis',
      agentId: 'research',
      estimatedComplexity: 'complex',
    });

    expect(decision.selectedTier).toBe('tier_3_cloud_antigravity');
    expect(decision.adapterName).toBe('gemini');
  });
});

describe('Milestone A2: Local Model Sidecar Security & Concurrency', () => {
  const token = 'test-secret-token-1234';
  const sidecar = new LocalModelSidecar({
    port: 11438,
    host: '127.0.0.1',
    authToken: token,
    ollamaEndpoint: 'http://127.0.0.1:11434',
  });

  it('starts sidecar and rejects unauthenticated requests on protected endpoints', async () => {
    await sidecar.start();

    // Health is public
    const healthRes = await fetch('http://127.0.0.1:11438/health');
    expect(healthRes.status).toBe(200);
    const healthData = await healthRes.json() as any;
    expect(healthData.sidecar).toBe('healthy');

    // Models endpoint requires token
    const unauthRes = await fetch('http://127.0.0.1:11438/models');
    expect(unauthRes.status).toBe(401);

    // With token
    const authRes = await fetch('http://127.0.0.1:11438/models', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(authRes.status).toBe(200);
    const modelsData = await authRes.json() as any;
    expect(Array.isArray(modelsData.models)).toBe(true);

    await sidecar.stop();
  });

  it('enforces loopback binding invariant', () => {
    expect(() => {
      new LocalModelSidecar({
        port: 11439,
        host: '0.0.0.0' as any,
        authToken: 'token',
        ollamaEndpoint: 'http://127.0.0.1:11434',
      });
    }).toThrow(/Security Violation: Local sidecar must bind strictly to 127.0.0.1/);
  });
});

describe('Milestone A2: Escalation Handoff Package', () => {
  it('creates sanitized, compact Antigravity handoff package with budget and forbidden boundaries', () => {
    const pkg = EscalationManager.createHandoff({
      taskId: 'task-a2-01',
      executionId: 'exec-a2-01',
      sourceTier: 'tier_1_local_slm',
      targetTier: 'tier_4_owner_human',
      reason: 'capability_exceeded',
      objective: 'Refactor memory retrieval indices',
      acceptanceCriteria: ['Zero query latency regression'],
      errorSummary: 'Local SLM unable to parse recursive AST',
      tokensUsed: 1250,
      turnCount: 3,
    });

    expect(pkg.escalationId).toMatch(/^esc-/);
    expect(pkg.reason).toBe('capability_exceeded');
    expect(pkg.checkpointDetails.turnCount).toBe(3);
    expect(pkg.forbiddenActions).toContain('security:modify_policy');
    expect(pkg.forbiddenActions).toContain('finance:payment');
  });
});
