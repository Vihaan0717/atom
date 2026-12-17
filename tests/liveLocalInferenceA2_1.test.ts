/**
 * AEGIS Adaptive Core A2.1 — Live Local Inference Acceptance Suite (qwen3:1.7b)
 * Exercises real Ollama inference on 127.0.0.1:11434 through:
 * - OllamaLocalModelAdapter
 * - LocalModelSidecar (127.0.0.1 + Bearer Auth)
 * - ModelRouter (Tier 1 selection)
 * - AgentRuntimeCoordinator -> ReactToolEngine -> SecurityGateway -> CAP-07.1 Memory -> A3 Learning
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { OllamaLocalModelAdapter } from '../src/core/localModelGateway';
import { LocalModelSidecar } from '../src/sidecar/localModelSidecar';
import { ModelRouter } from '../src/core/modelRouter';
import { AgentRuntimeCoordinator, InMemoryTaskLifecycleRepository } from '../src/core/agentRuntimeCoordinator';
import { ReactToolEngine } from '../src/core/reactToolEngine';
import { Cap03ToolRegistry } from '../src/core/toolRegistry';
import { SecurityGateway } from '../src/core/securityGateway';
import { InMemoryToolExecutionRepository } from '../src/core/cap03Repositories';
import { InMemoryKnowledgeMemoryRepository } from '../src/core/cap07Repositories';
import { HybridRetrievalService } from '../src/core/knowledgeMemoryEngine';
import { InMemoryLearningRepository } from '../src/core/learningRepositories';
import { LearningProposalEngine } from '../src/core/learningProposalEngine';
import type { AIProviderAdapter } from '../src/core/aiAdapter';
import type { AIRequest, AIResponse } from '../src/core/types';

const OLLAMA_ENDPOINT = 'http://127.0.0.1:11434';
const MODEL_ID = 'qwen3:1.7b';

function makeMockFallback(): AIProviderAdapter {
  return {
    name: 'mock',
    async generate(_req: AIRequest): Promise<AIResponse> {
      return { provider: 'mock', content: 'fallback', functionCalls: [], tokensUsed: 5, pausedForQuota: false };
    },
    async generateStructured<T>(_req: AIRequest) {
      return { data: null as T | null, raw: { provider: 'mock' as const, content: 'fallback', tokensUsed: 5, pausedForQuota: false } };
    },
    async healthCheck() {
      return { ok: true, provider: 'mock' as const, latencyMs: 1 };
    },
  };
}

describe('A2.1 Live Local Inference Acceptance (qwen3:1.7b)', () => {
  let ollamaAvailable = false;
  const adapter = new OllamaLocalModelAdapter(OLLAMA_ENDPOINT, undefined, 45000);
  const sidecarToken = `aegis_live_${crypto.randomUUID()}`;
  const sidecar = new LocalModelSidecar({
    port: 11445,
    host: '127.0.0.1',
    authToken: sidecarToken,
    ollamaEndpoint: OLLAMA_ENDPOINT,
  });

  beforeAll(async () => {
    const health = await adapter.healthCheck();
    if (health.ok) {
      const models = await adapter.listInstalledModels();
      ollamaAvailable = models.some((m) => m === MODEL_ID || m.startsWith(`${MODEL_ID}:`));
    }
    if (ollamaAvailable) {
      await sidecar.start();
    }
  });

  afterAll(async () => {
    if (ollamaAvailable) {
      await sidecar.stop();
    }
  });

  it('1. Health & Inventory: confirms Ollama is reachable and qwen3:1.7b is installed', async () => {
    if (!ollamaAvailable) return;
    const health = await adapter.healthCheck();
    expect(health.ok).toBe(true);
    const installed = await adapter.isModelInstalled(MODEL_ID);
    expect(installed).toBe(true);
  });

  it('2. Sidecar Proxy & Simple Instruction: executes real inference via 127.0.0.1 sidecar', async () => {
    if (!ollamaAvailable) return;
    const start = Date.now();
    const res = await fetch('http://127.0.0.1:11445/chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sidecarToken}`,
      },
      body: JSON.stringify({
        model: MODEL_ID,
        messages: [{ role: 'user', content: 'Reply with exactly the word READY.' }],
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as any;
    const elapsedMs = Date.now() - start;
    console.log(`[LIVE] Sidecar /chat latency: ${elapsedMs}ms, eval_count: ${data.eval_count ?? 'n/a'}`);
    expect(data.message?.content).toBeTruthy();
  }, 60000);

  it('3. Structured JSON Output: produces valid JSON conforming to schema', async () => {
    if (!ollamaAvailable) return;
    const result = await adapter.generateStructured<{ intent: string; language: string }>({
      agentId: 'jarvis',
      model: MODEL_ID,
      prompt: 'Classify this request into JSON with keys "intent" and "language": "Find pizza near me"',
      jsonSchema: {
        type: 'object',
        properties: {
          intent: { type: 'string' },
          language: { type: 'string' },
        },
        required: ['intent', 'language'],
      },
      temperature: 0,
    });

    console.log('[LIVE] Structured JSON output:', result.data);
    expect(result.data).not.toBeNull();
    expect(typeof result.data?.intent).toBe('string');
    expect(typeof result.data?.language).toBe('string');
  }, 60000);

  it('4. Tool-Call Normalization: suggests allowlisted read-only tool with valid arguments', async () => {
    if (!ollamaAvailable) return;
    const res = await adapter.generate({
      agentId: 'jarvis',
      model: MODEL_ID,
      prompt: 'Search for pizza places near Madhapur using the places_search_nearby tool.',
      toolDeclarations: [
        {
          name: 'places_search_nearby',
          description: 'Search nearby places by query',
          parameters: {
            type: 'object',
            properties: {
              query: { type: 'string' },
            },
            required: ['query'],
          },
        },
      ],
      temperature: 0,
    });

    console.log('[LIVE] Tool-call normalization:', JSON.stringify(res.functionCalls));
    expect(res.functionCalls?.length).toBeGreaterThanOrEqual(1);
    expect(res.functionCalls?.[0].name).toBe('places_search_nearby');
  }, 60000);

  it('5. Multilingual Comprehension: understands Telugu, Hindi, and English prompts', async () => {
    if (!ollamaAvailable) return;
    const teRes = await adapter.generate({
      agentId: 'jarvis',
      model: MODEL_ID,
      prompt: 'What is the user asking for in English (one short sentence)? Text: "నా దగ్గర మంచి బిర్యానీ రెస్టారెంట్ ఎక్కడ ఉంది?"',
      temperature: 0.1,
      maxTokens: 128,
      think: false,
    } as any);
    console.log('[LIVE] Telugu comprehension:', teRes.content.slice(0, 120));
    expect(teRes.content.toLowerCase()).toMatch(/biryani|restaurant|food|where|find/);

    const hiRes = await adapter.generate({
      agentId: 'jarvis',
      model: MODEL_ID,
      prompt: 'What is the user asking for in English (one short sentence)? Text: "आसपास कोई मेडिकल स्टोर या अस्पताल है क्या?"',
      temperature: 0.1,
      maxTokens: 128,
      think: false,
    } as any);
    console.log('[LIVE] Hindi comprehension:', hiRes.content.slice(0, 120));
    expect(hiRes.content.toLowerCase()).toMatch(/medical|store|hospital|pharmacy|near/);
  }, 90000);

  it('6. End-to-End Adaptive Runtime: ModelRouter -> Coordinator -> ReAct -> CAP-07.1 Memory -> A3 Learning', async () => {
    if (!ollamaAvailable) return;

    const router = new ModelRouter(makeMockFallback(), adapter, undefined, false);
    const decision = await router.route({
      taskObjective: 'Summarize the system health check',
      agentId: 'jarvis',
      estimatedComplexity: 'simple',
    });

    expect(decision.selectedTier).toBe('tier_1_local_slm');
    expect(decision.modelId).toBe(MODEL_ID);

    // Seed CAP-07.1 memory
    const knowledgeRepo = new InMemoryKnowledgeMemoryRepository();
    await knowledgeRepo.saveMemory({
      id: 'mem-live-01',
      category: 'procedural',
      scope: 'agent:jarvis',
      lifecycleState: 'active',
      content: 'Always verify D1 health before running migrations.',
      contentHash: 'hash-live-01',
      provenanceJson: JSON.stringify({ source: 'owner_manual' }),
      confidenceLabel: 'corroborated',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const retrievalService = new HybridRetrievalService(knowledgeRepo);

    // Wire ReactToolEngine with live OllamaLocalModelAdapter (bound to qwen3:1.7b)
    const liveAdapterWrapper: AIProviderAdapter = {
      name: 'mock',
      generate: (req) => adapter.generate({ ...req, model: MODEL_ID }),
      generateStructured: (req) => adapter.generateStructured({ ...req, model: MODEL_ID }),
      healthCheck: () => adapter.healthCheck(),
    };

    const registry = new Cap03ToolRegistry();
    const gateway = new SecurityGateway();
    const toolExecRepo = new InMemoryToolExecutionRepository();
    const reactEngine = new ReactToolEngine(
      liveAdapterWrapper,
      registry,
      gateway,
      toolExecRepo,
      undefined,
      undefined,
      undefined,
      undefined,
      knowledgeRepo,
      retrievalService
    );

    const lifecycleRepo = new InMemoryTaskLifecycleRepository();
    const learningRepo = new InMemoryLearningRepository();
    const learningEngine = new LearningProposalEngine(learningRepo, knowledgeRepo);

    const coordinator = new AgentRuntimeCoordinator(
      reactEngine,
      lifecycleRepo,
      undefined,
      retrievalService,
      toolExecRepo,
      learningEngine,
      router
    );

    const task = await coordinator.submitTask({
      objective: 'Summarize what to check before running D1 migrations.',
      agentId: 'jarvis',
    });

    expect(task.routingDecision?.selectedTier).toBe('tier_1_local_slm');
    expect(task.routingDecision?.modelId).toBe(MODEL_ID);

    const exec = await coordinator.executeTask(task.taskId, { maxTurns: 2 });
    console.log('[LIVE] E2E Coordinator status:', exec.record.state, 'Output:', exec.record.finalOutput?.slice(0, 120));
    expect(exec.record.state).toBe('COMPLETED');

    const exp = await learningRepo.getExperienceByIdempotencyKey(`exp_${task.taskId}_${exec.record.executionId}`);
    expect(exp).toBeDefined();
    expect(exp?.outcome).toBe('success');
  }, 90000);
});
