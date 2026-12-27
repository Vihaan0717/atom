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
});
