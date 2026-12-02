/**
 * AEGIS VOICE-03.2 — Full Local Voice Orchestration Acceptance Tests
 */
import { describe, expect, it, vi } from 'vitest';
import { DevVoiceHarness } from '../src/core/devVoiceHarness';
import { VoiceSessionManager } from '../src/core/voiceSessionManager';
import { BrowserMicController } from '../src/client/voiceMicController';
import { ModelRouter } from '../src/core/modelRouter';
import type { AIProviderAdapter } from '../src/core/aiAdapter';
import type { AIRequest, AIResponse } from '../src/core/types';

function makeMockAI(): AIProviderAdapter {
  return {
    name: 'mock',
    async generate(_req: AIRequest): Promise<AIResponse> {
      return { provider: 'mock', content: 'ok', functionCalls: [], tokensUsed: 5, pausedForQuota: false };
    },
    async generateStructured<T>(_req: AIRequest) {
      return { data: null as T | null, raw: { provider: 'mock' as const, content: 'ok', tokensUsed: 5, pausedForQuota: false } };
    },
    async healthCheck() {
      return { ok: true, provider: 'mock' as const, latencyMs: 1 };
    },
  };
}

describe('VOICE-03.2: DevVoiceHarness & Full Local Orchestration', () => {
  it('blocks DevVoiceHarness in production mode', () => {
    expect(() => new DevVoiceHarness('production')).toThrow(/SECURITY_BLOCK/);
  });

  it('orchestrates te-IN, hi-IN, and en-IN turns through DevVoiceHarness -> ModelRouter -> Barge-In', async () => {
    const harness = new DevVoiceHarness('test');
    const session = new VoiceSessionManager(harness, harness);
    const router = new ModelRouter(makeMockAI());
    const stopAudio = vi.fn();
    const mic = new BrowserMicController({
      async getUserMedia() {
        return { getTracks: () => [{ stop: vi.fn() }] };
      },
    });

    for (const lang of ['te-IN', 'hi-IN', 'en-IN'] as const) {
      const turn = await session.handleUserTurn(new Uint8Array(640), lang);
      expect(turn.activeLanguage).toBe(lang);

      const routing = await router.route({
        taskObjective: turn.transcript,
        agentId: 'jarvis',
        estimatedComplexity: 'simple',
      });
      expect(routing.selectedTier).toBeDefined();

      mic.registerPlayback({ stop: stopAudio });
      const tts = await session.speakResponse('Searching now.', lang);
      expect(tts.audioBytes).toBeGreaterThan(0);
    }

    await mic.startCapture();
    expect(stopAudio).toHaveBeenCalled();
    mic.stopCapture();
  });
});
