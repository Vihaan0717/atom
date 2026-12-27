import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatAgentPersonaPrompt } from '../src/core/agentVoiceProfiles';
import { SarvamProductionAdapter } from '../src/core/sarvamSpeechAdapter';
import { VoiceIntentRouter } from '../src/core/voiceIntentRouter';
import { MockSpeechProvider, VoiceSessionManager } from '../src/core/voiceSessionManager';

function createValidWavBase64(pcm: number[] = [1, 2, 3, 4]): string {
  const buf = new Uint8Array(44 + pcm.length);
  const view = new DataView(buf.buffer);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  view.setUint32(4, 36 + pcm.length, true);
  buf.set([0x57, 0x41, 0x56, 0x45], 8);
  buf.set([0x66, 0x6d, 0x74, 0x20], 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  buf.set([0x64, 0x61, 0x74, 0x61], 36);
  view.setUint32(40, pcm.length, true);
  buf.set(pcm, 44);
  return Buffer.from(buf).toString('base64');
}

describe('AEGIS JARVIS — Modern Conversational Telugu Voice Standard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('routes casual Telugu, Hyderabad-style, and Telugu-English code-switched utterances to te-IN', () => {
    const router = new VoiceIntentRouter();

    const samples = [
      'ఏంటి బ్రో, ఈరోజు ప్లాన్ ఏంటి?',
      'Nizamabad lo manchi biryani ekkada undi?',
      'నా laptop battery check చెయ్యి',
      'Meeting 5 ki schedule cheyyi',
      'అమ్మకి కాల్ చెయ్యి',
      'ఈరోజు weather ఎలా ఉంది?',
    ];

    for (const utterance of samples) {
      const route = router.route({ utterance });
      expect(route.detectedLanguage).toBe('te-IN');
    }
  });

  it('preserves te-IN across follow-up questions in the same VoiceSessionManager session', async () => {
    const speech = new MockSpeechProvider();
    const session = new VoiceSessionManager(speech, speech);

    const turn1 = await session.handleUserTurn('Nizamabad lo manchi biryani ekkada undi?');
    expect(turn1.activeLanguage).toBe('te-IN');

    // Follow-up in same session without explicit Telugu script
    const turn2 = await session.handleUserTurn('Open now?', turn1.activeLanguage);
    expect(turn2.activeLanguage).toBe('te-IN');
  });

  it('includes modern conversational Telugu guidance in JARVIS persona prompt', () => {
    const prompt = formatAgentPersonaPrompt('jarvis', 'te-IN');
    expect(prompt).toContain('Telugu Style:');
    expect(prompt).toContain('everyday spoken Telugu');
    expect(prompt).toContain('not literary or textbook Telugu');
  });

  it('synthesizes spoken conversational Telugu responses through SarvamProductionAdapter', async () => {
    const wavB64 = createValidWavBase64([10, 20, 30, 40]);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ audios: [wavB64] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new SarvamProductionAdapter({ apiKey: 'test-key-000', liveEnabled: true });
    const session = new VoiceSessionManager(new MockSpeechProvider(), adapter);

    const spoken = await session.speakResponse(
      'సరే, మీ 5 PM meeting reminder set చేశాను.',
      'te-IN',
      'jarvis'
    );

    expect(spoken.cancelled).toBe(false);
    expect(spoken.audioBytes).toBe(48);
    expect(spoken.audioData).toBeInstanceOf(Uint8Array);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.language_code).toBe('te-IN');
    expect(body.text).toContain('reminder set చేశాను');
  });

  it('does not false-positive ordinary English sentences as te-IN', () => {
    const router = new VoiceIntentRouter();
    const englishSamples = [
      'Tell me the weather today',
      'Schedule a meeting at 5 PM',
      'Check my laptop battery status',
      'Find a good restaurant near me',
      'Call mom when I get home',
    ];
    for (const utterance of englishSamples) {
      expect(router.route({ utterance }).detectedLanguage).toBe('en-IN');
    }
  });

  it('delivers Telugu persona instructions through ReactToolEngine to the model and synthesizes playable WAV', async () => {
    const { ReactToolEngine } = await import('../src/core/reactToolEngine');

    const capturedPrompts: string[] = [];
    const mockAi = {
      generate: vi.fn().mockImplementation(async (req: { prompt: string }) => {
        capturedPrompts.push(req.prompt);
        return {
          content: 'సరే, మీ 5 PM meeting reminder set చేశాను.',
          providerId: 'mock_qwen',
          model: 'qwen3:1.7b',
          usage: { inputTokens: 20, outputTokens: 12 },
          toolCalls: [],
        };
      }),
    };

    const execRecord = {
      id: 'exec-te-1',
      taskId: 'telugu-task-1',
      agentId: 'jarvis',
      status: 'running',
      turnCount: 0,
      toolCallCount: 0,
      tokensUsed: 0,
    };
    const mockToolRepo = {
      createExecution: vi.fn().mockResolvedValue(execRecord),
      getExecution: vi.fn().mockResolvedValue(execRecord),
      updateExecution: vi.fn().mockResolvedValue({ ...execRecord, status: 'completed' }),
      listToolCalls: vi.fn().mockResolvedValue([]),
    };
    const mockRegistry = { listForAgent: vi.fn().mockReturnValue([]) };
    const mockGateway = { checkPermission: vi.fn().mockReturnValue({ allowed: true }) };

    const engine = new ReactToolEngine(
      mockAi as never,
      mockRegistry as never,
      mockGateway as never,
      mockToolRepo as never
    );

    const execRes = await engine.execute({
      taskId: 'telugu-task-1',
      agentId: 'jarvis',
      objective: 'Meeting 5 ki schedule cheyyi',
      preferredLanguage: 'te-IN',
      maxTurns: 1,
      memoryEnabled: false,
    });

    expect(capturedPrompts.length).toBe(1);
    expect(capturedPrompts[0]).toContain('Telugu Style:');
    expect(capturedPrompts[0]).toContain('everyday spoken Telugu');
    expect(execRes.finalOutput).toContain('reminder set చేశాను');

    const wavB64 = createValidWavBase64([10, 20, 30, 40]);
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ audios: [wavB64] }),
      })
    );

    const adapter = new SarvamProductionAdapter({ apiKey: 'test-key-000', liveEnabled: true });
    const session = new VoiceSessionManager(new MockSpeechProvider(), adapter);
    const spoken = await session.speakResponse(execRes.finalOutput!, 'te-IN', 'jarvis');
    expect(spoken.cancelled).toBe(false);
    expect(spoken.audioBytes).toBe(48);
  });
});
