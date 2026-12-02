/**
 * AEGIS VOICE-02.4 — Audio Frame Pipeline & Local Conversation Integration Tests
 */
import { describe, expect, it, vi } from 'vitest';
import { AudioConverter, AudioCodecValidator } from '../src/core/audioCodecAdapter';
import { BrowserMicController } from '../src/client/voiceMicController';
import { MockSpeechProvider, VoiceSessionManager } from '../src/core/voiceSessionManager';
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

describe('VOICE-02.4: Audio Frame Pipeline -> VoiceSessionManager -> ModelRouter', () => {
  it('processes 48kHz Float32 -> 16kHz PCM16LE -> VoiceSessionManager -> ModelRouter -> TTS playback & barge-in', async () => {
    // 1. Float32 48kHz -> 16kHz PCM16LE
    const float48k = new Float32Array(960); // 20ms
    for (let i = 0; i < float48k.length; i++) {
      float48k[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000);
    }
    const pcm16k = AudioConverter.downsamplePcm16Le(AudioConverter.float32ToPcm16Le(float48k), 48000, 16000);
    expect(pcm16k.byteLength).toBe(640); // 320 samples * 2 bytes
    expect(
      AudioCodecValidator.validateFrame({
        sessionId: 'sess-24',
        turnId: 'turn-1',
        sequenceNumber: 1,
        encoding: 'pcm_s16le',
        sampleRate: 16000,
        channels: 1,
        durationMs: 20,
        payload: pcm16k,
      }).valid
    ).toBe(true);

    // 2. VoiceSessionManager + ModelRouter
    const speech = new MockSpeechProvider();
    const session = new VoiceSessionManager(speech, speech);
    const router = new ModelRouter(makeMockAI());

    const turn = await session.handleUserTurn('Find pizza places near me in Madhapur 500081', 'en-IN');
    expect(turn.route.intent).toBe('FOOD_DISCOVERY_OR_ORDER');

    const routing = await router.route({
      taskObjective: turn.transcript,
      agentId: 'jarvis',
      estimatedComplexity: 'simple',
    });
    expect(routing.selectedTier).toBe('tier_0_deterministic');

    // 3. Playback & Barge-In
    const stopAudio = vi.fn();
    const mic = new BrowserMicController({
      async getUserMedia() {
        return { getTracks: () => [{ stop: vi.fn() }] };
      },
    });
    mic.registerPlayback({ stop: stopAudio });
    await session.speakResponse('Searching pizza places near Madhapur.');

    await mic.startCapture();
    expect(stopAudio).toHaveBeenCalledTimes(1);
    mic.stopCapture();
  });
});
