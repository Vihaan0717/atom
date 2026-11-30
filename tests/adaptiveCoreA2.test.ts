/**
 * Milestone A2: Local Model Gateway, Multi-Tier Router & Escalation Manager Tests
 */
import { describe, expect, it } from 'vitest';
import { LocalModelAdapter } from '../src/core/localModelAdapter';
import { ModelRouter, type RoutingContext } from '../src/core/modelRouter';
import { EscalationManager } from '../src/core/escalationManager';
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

describe('Milestone A2: Local Model Gateway, Routing & Escalation', () => {
  it('A2-01: routes deterministic formatting tasks directly to Tier 0', async () => {
    const deterministic = makeMockAI('mock', 'Clean formatted output');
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
    const router = new ModelRouter(makeMockAI('mock', ''));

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

  it('A2-03: routes routine tasks to Tier 1 local SLM when local adapter is healthy', async () => {
    const deterministic = makeMockAI('mock', 'fallback');
    const localAdapter = new LocalModelAdapter({
      endpoint: 'http://127.0.0.1:11434',
      model: 'qwen2.5-coder:1.5b',
    });

    // Mock localAdapter.healthCheck to return healthy
    localAdapter.healthCheck = async () => ({ ok: true, provider: 'mock', latencyMs: 5 });

    const router = new ModelRouter(deterministic, localAdapter);
    const decision = await router.route({
      taskObjective: 'Summarize the git status of the project',
      agentId: 'jarvis',
      estimatedComplexity: 'simple',
    });

    expect(decision.selectedTier).toBe('tier_1_local_slm');
    expect(decision.estimatedCost).toContain('₹0 (Local Compute)');
  });

  it('A2-04: escalates to cloud tier when permitted, or Tier 4 handoff when cloud is disabled', async () => {
    const deterministic = makeMockAI('mock', 'fallback');
    const cloudAdapter = makeMockAI('gemini', 'cloud response');

    // Scenario A: Cloud tier disabled -> escalates to Tier 4 human handoff
    const routerNoCloud = new ModelRouter(deterministic, undefined, cloudAdapter, false);
    const decisionNoCloud = await routerNoCloud.route({
      taskObjective: 'Redesign entire multi-agent distributed consensus algorithm',
      agentId: 'commander',
      estimatedComplexity: 'complex',
      failureCount: 2,
    });
    expect(decisionNoCloud.selectedTier).toBe('tier_4_owner_human');
    expect(decisionNoCloud.requiresOwnerApproval).toBe(true);

    // Scenario B: Cloud tier allowed -> escalates to Tier 3 cloud/Antigravity
    const routerWithCloud = new ModelRouter(deterministic, undefined, cloudAdapter, true);
    const decisionWithCloud = await routerWithCloud.route({
      taskObjective: 'Redesign entire multi-agent distributed consensus algorithm',
      agentId: 'commander',
      estimatedComplexity: 'complex',
      failureCount: 2,
    });
    expect(decisionWithCloud.selectedTier).toBe('tier_3_cloud_antigravity');
    expect(decisionWithCloud.requiresOwnerApproval).toBe(false);
  });

  it('A2-05: EscalationManager constructs compact handoff packages with invariants', () => {
    const handoff = EscalationManager.createHandoff({
      taskId: 'task-esc-001',
      executionId: 'exec-123',
      sourceTier: 'tier_1_local_slm',
      targetTier: 'tier_3_cloud_antigravity',
      reason: 'repeated_failure',
      objective: 'Fix WebGL Three.js render context loss',
      acceptanceCriteria: ['Canvas renders 60fps', 'Zero console warnings'],
      turnCount: 4,
      tokensUsed: 120,
      gitCheckpoint: 'b0a16a5',
      lastObservations: ['WebGL: Context lost event triggered'],
      errorSummary: 'Three.js animation loop failed to recover WebGL context on resize',
    });

    expect(handoff.escalationId).toMatch(/^esc-/);
    expect(handoff.checkpointDetails.taskId).toBe('task-esc-001');
    expect(handoff.checkpointDetails.gitCheckpoint).toBe('b0a16a5');
    expect(handoff.attemptedTrace.lastObservations).toContain('WebGL: Context lost event triggered');
    expect(handoff.forbiddenActions).toContain('security:modify_policy');
    expect(handoff.forbiddenActions).toContain('finance:payment');
  });

  it('A2-06: LocalModelAdapter handles timeout and connection failure gracefully', async () => {
    const localAdapter = new LocalModelAdapter({
      endpoint: 'http://127.0.0.1:54321', // Unreachable port
      model: 'qwen2.5-coder:1.5b',
      timeoutMs: 50,
    });

    const res = await localAdapter.generate({
      agentId: 'developer',
      prompt: 'Refactor code',
    });

    expect(res.tokensUsed).toBe(0);
    expect(res.content).toMatch(/Local model error|timed out/);
    expect(res.pausedForQuota).toBe(false);
  });
});
