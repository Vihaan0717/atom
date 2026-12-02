/**
 * AEGIS VOICE-03.3 — Real Local Spoken-Conversation Integration (Opt-In Live Qwen3)
 * Pipeline: DevVoiceHarness (Simulated STT) -> AgentRuntimeCoordinator -> ModelRouter -> qwen3:1.7b -> DevVoiceHarness (TTS)
 */
import { describe, expect, it } from 'vitest';
import { DevVoiceHarness } from '../src/core/devVoiceHarness';
import { VoiceSessionManager } from '../src/core/voiceSessionManager';
import { OllamaLocalModelAdapter } from '../src/core/localModelGateway';
import { ModelRouter } from '../src/core/modelRouter';
import { AgentRuntimeCoordinator, InMemoryTaskLifecycleRepository } from '../src/core/agentRuntimeCoordinator';
import { ReactToolEngine } from '../src/core/reactToolEngine';
import { Cap03ToolRegistry } from '../src/core/toolRegistry';
import { SecurityGateway } from '../src/core/securityGateway';
import { InMemoryToolExecutionRepository } from '../src/core/cap03Repositories';
import type { AIProviderAdapter } from '../src/core/aiAdapter';
import type { AIRequest, AIResponse } from '../src/core/types';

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

describe('VOICE-03.3: Live Local Qwen3 Spoken-Conversation Pipeline', () => {
  it('routes simulated STT transcript through AgentRuntimeCoordinator + ModelRouter -> qwen3:1.7b', async () => {
    const ollama = new OllamaLocalModelAdapter('http://127.0.0.1:11434', undefined, 60000);
    const health = await ollama.healthCheck();
    if (!health.ok) {
      console.log('[SKIP] Ollama not reachable');
      return;
    }

    const harness = new DevVoiceHarness('test');
    const session = new VoiceSessionManager(harness, harness);
    const turn = await session.handleUserTurn(new Uint8Array(640), 'en-IN');

    const router = new ModelRouter(makeMockFallback(), ollama, undefined, false);
    const liveWrapper: AIProviderAdapter = {
      name: 'mock',
      generate: (req) => ollama.generate({ ...req, model: MODEL_ID, think: false }),
      generateStructured: (req) => ollama.generateStructured({ ...req, model: MODEL_ID, think: false }),
      healthCheck: () => ollama.healthCheck(),
    };

    const reactEngine = new ReactToolEngine(
      liveWrapper,
      new Cap03ToolRegistry(),
      new SecurityGateway(),
      new InMemoryToolExecutionRepository()
    );
    const coordinator = new AgentRuntimeCoordinator(
      reactEngine,
      new InMemoryTaskLifecycleRepository(),
      undefined,
      undefined,
      undefined,
      undefined,
      router
    );

    const start = Date.now();
    const task = await coordinator.submitTask({ objective: turn.transcript, agentId: 'jarvis' });
    expect(task.routingDecision?.selectedTier).toBe('tier_1_local_slm');
    expect(task.routingDecision?.modelId).toBe(MODEL_ID);

    const exec = await coordinator.executeTask(task.taskId, { maxTurns: 3 });
    const latencyMs = Date.now() - start;

    console.log('[VOICE-03.3 LIVE QWEN]', {
      model: MODEL_ID,
      transcript: turn.transcript,
      state: exec.record.state,
      latencyMs,
      tokens: exec.result?.execution.tokensUsed,
      output: exec.record.finalOutput?.slice(0, 100),
    });

    expect(exec.record.state).toBe('COMPLETED');
    const tts = await session.speakResponse(exec.record.finalOutput || 'Done.', 'en-IN');
    expect(tts.audioBytes).toBeGreaterThan(0);
  }, 90000);
});
