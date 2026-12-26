import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAllAgents } from '../src/core/agentRegistry';
import {
  VERIFIED_BULBUL_V4_SPEAKERS,
  formatAgentPersonaPrompt,
  getAgentSpeakerForLanguage,
  getAgentVoiceProfile,
  getAllAgentVoiceProfiles,
  mapPitchToSarvam,
  mapRateToSarvamPace,
} from '../src/core/agentVoiceProfiles';
import { chunkTextForTts, SarvamProductionAdapter } from '../src/core/sarvamSpeechAdapter';
import { playAudioBytes } from '../src/client/VoicePanel';
import { MockSpeechProvider, VoiceSessionManager, type TextToSpeechProvider } from '../src/core/voiceSessionManager';

describe('Agent Voice Profiles & Personas', () => {
  it('assigns a distinct voice profile, tone, POV, and personality to every registered agent', () => {
    const agents = getAllAgents();
    const profiles = getAllAgentVoiceProfiles();

    expect(profiles.length).toBe(agents.length);

    const tones = new Set<string>();
    const speakers = new Set<string>();
    const genders = new Set<string>();

    for (const agent of agents) {
      const profile = getAgentVoiceProfile(agent.id);
      expect(profile).toBeDefined();
      expect(profile.agentId).toBe(agent.id);
      expect(profile.displayName).toBe(agent.name);
      expect(profile.pitch).toBeGreaterThanOrEqual(0.5);
      expect(profile.pitch).toBeLessThanOrEqual(2.0);
      expect(profile.rate).toBeGreaterThanOrEqual(0.5);
      expect(profile.rate).toBeLessThanOrEqual(2.0);
      expect(profile.pov.trim().length).toBeGreaterThan(20);
      expect(profile.personality.trim().length).toBeGreaterThan(20);
      expect(profile.signatureStyle.trim().length).toBeGreaterThan(10);

      tones.add(profile.tone);
      speakers.add(profile.ttsSpeakerHint);
      genders.add(profile.gender);
    }

    expect(tones.size).toBe(agents.length);
    expect(speakers.size).toBe(VERIFIED_BULBUL_V4_SPEAKERS.length);
    expect(genders.has('male')).toBe(true);
    expect(genders.has('female')).toBe(true);
    expect(genders.has('neutral')).toBe(true);
  });

  it('formats a persona prompt containing POV, personality, and voice metadata', () => {
    const prompt = formatAgentPersonaPrompt('auditor');
    expect(prompt).toContain('Agent: Auditor (auditor)');
    expect(prompt).toContain('Voice: male, skeptical-precise');
    expect(prompt).toContain('POV:');
    expect(prompt).toContain('Personality:');
    expect(prompt).toContain('Delivery:');
  });

  it('passes the selected agent voice profile into VoiceSessionManager.speakResponse', async () => {
    const speech = new MockSpeechProvider();
    const session = new VoiceSessionManager(speech, speech);

    const jarvisResult = await session.speakResponse('Good morning. Priorities are ready.', 'en-IN', 'jarvis');
    expect(jarvisResult.speakerHint).toBe('shubh_hi_customer');
    expect(jarvisResult.voiceProfile?.gender).toBe('male');
    expect(jarvisResult.voiceProfile?.tone).toBe('calm-authoritative');

    const researchResult = await session.speakResponse('I found three primary sources.', 'en-IN', 'research');
    expect(researchResult.speakerHint).toBe('aparna_en_edtech');
    expect(researchResult.voiceProfile?.gender).toBe('female');
    expect(researchResult.voiceProfile?.tone).toBe('curious-analytical');

    const defaultResult = await session.speakResponse('Neutral fallback.', 'en-IN');
    expect(defaultResult.speakerHint).toBeUndefined();
    expect(defaultResult.voiceProfile).toBeUndefined();
  });

  it('maps pitch and rate to Sarvam ranges and selects language-aware speakers', () => {
    expect(mapPitchToSarvam(1.0)).toBe(0);
    expect(mapPitchToSarvam(0.5)).toBe(-0.25);
    expect(mapPitchToSarvam(2.0)).toBe(0.5);
    expect(mapPitchToSarvam(0.0)).toBe(-0.5);
    expect(mapPitchToSarvam(3.0)).toBe(0.5);

    expect(mapRateToSarvamPace(1.0)).toBe(1.0);
    expect(mapRateToSarvamPace(0.2)).toBe(0.5);
    expect(mapRateToSarvamPace(2.5)).toBe(2.0);

    expect(getAgentSpeakerForLanguage('research', 'en-IN')).toBe('aparna_en_edtech');
    expect(getAgentSpeakerForLanguage('research', 'hi-IN')).toBe('shubh_hi_customer');
    expect(getAgentSpeakerForLanguage('research', 'te-IN')).toBe('simran_en_customer');
  });

  it('pins every configured agent speaker ID to the verified Bulbul v4 Flash catalogue', () => {
    const verified = new Set<string>(VERIFIED_BULBUL_V4_SPEAKERS);
    for (const profile of getAllAgentVoiceProfiles()) {
      expect(verified.has(profile.ttsSpeakerHint)).toBe(true);
      expect(verified.has(profile.speakersByLanguage['en-IN'])).toBe(true);
      expect(verified.has(profile.speakersByLanguage['hi-IN'])).toBe(true);
      expect(verified.has(profile.speakersByLanguage['te-IN'])).toBe(true);
    }
  });

  it('sends exact REST fields, decodes base64 audio, and handles fallback payload', async () => {
    const sampleBytes = new Uint8Array([82, 73, 70, 70]); // "RIFF"
    const sampleB64 = Buffer.from(sampleBytes).toString('base64');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ audios: [sampleB64] }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new SarvamProductionAdapter({
      apiKey: 'test-key-000',
      liveEnabled: true,
    });
    const session = new VoiceSessionManager(new MockSpeechProvider(), adapter);

    const res = await session.speakResponse('నమస్కారం', 'te-IN', 'auditor');
    expect(res.speakerHint).toBe('simran_en_customer');
    expect(res.audioBytes).toBe(4);
    expect(res.audioData).toEqual(sampleBytes);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body).toEqual({
      model: 'bulbul:v4-flash',
      language_code: 'te-IN',
      speaker: 'simran_en_customer',
      pitch: -0.06,
      pace: 0.95,
      text: 'నమస్కారం',
    });

    await session.speakResponse('Fallback voice', 'en-IN');
    const [, fallbackInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    const fallbackBody = JSON.parse(String(fallbackInit.body));
    expect(fallbackBody).toEqual({
      model: 'bulbul:v4-flash',
      language_code: 'en-IN',
      speaker: 'simran_en_customer',
      pitch: 0,
      pace: 1,
      text: 'Fallback voice',
    });
  });

  it('does not report voiceProfile as applied when provider lacks synthesizeWithProfile', async () => {
    const basicTts: TextToSpeechProvider = {
      providerId: 'basic_tts',
      async synthesize(text) {
        return { audioBytes: text.length, durationMs: 200, cancelled: false };
      },
    };
    const session = new VoiceSessionManager(new MockSpeechProvider(), basicTts);
    const res = await session.speakResponse('Hello', 'en-IN', 'jarvis');
    expect(res.voiceProfile).toBeUndefined();
  });

  it('resets isSpeaking() to false when TTS synthesis rejects', async () => {
    const failingTts: TextToSpeechProvider = {
      providerId: 'failing_tts',
      async synthesize() {
        throw new Error('TTS_DOWN');
      },
      async synthesizeWithProfile() {
        throw new Error('TTS_PROFILE_DOWN');
      },
    };
    const session = new VoiceSessionManager(new MockSpeechProvider(), failingTts);

    await expect(session.speakResponse('Hello', 'en-IN', 'jarvis')).rejects.toThrow('TTS_PROFILE_DOWN');
    expect(session.isSpeaking()).toBe(false);
  });

  it('chunks responses over 2,500 characters and concatenates decoded audio', async () => {
    const longText = `${'A'.repeat(1800)}. ${'B'.repeat(1800)}.`;
    const chunks = chunkTextForTts(longText, 2500);
    expect(chunks.length).toBe(2);
    expect(chunks[0].length).toBeLessThanOrEqual(2500);
    expect(chunks[1].length).toBeLessThanOrEqual(2500);

    const part1 = Buffer.from([1, 2]).toString('base64');
    const part2 = Buffer.from([3, 4]).toString('base64');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ audios: [part1] }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ audios: [part2] }) });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new SarvamProductionAdapter({ apiKey: 'test-key-000', liveEnabled: true });
    const res = await adapter.synthesizeWithProfile(longText, 'en-IN', getAgentVoiceProfile('jarvis'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.audioBytes).toBe(4);
    expect(res.audioData).toEqual(new Uint8Array([1, 2, 3, 4]));
  });

  it('plays WAV audio bytes and revokes object URLs on both success and failure', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:mock-audio-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    let capturedAudio: { onended?: () => void; onerror?: () => void; play: () => Promise<void> } | null = null;
    vi.stubGlobal(
      'Audio',
      class {
        onended?: () => void;
        onerror?: () => void;
        constructor(public readonly src: string) {
          capturedAudio = this;
        }
        async play() {
          this.onended?.();
        }
      }
    );

    await playAudioBytes(new Uint8Array([82, 73, 70, 70]));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-audio-url');

    vi.stubGlobal(
      'Audio',
      class {
        onended?: () => void;
        onerror?: () => void;
        async play() {
          throw new Error('AUTOPLAY_BLOCKED');
        }
      }
    );

    await expect(playAudioBytes(new Uint8Array([82, 73, 70, 70]))).rejects.toThrow('AUTOPLAY_BLOCKED');
    expect(revokeObjectURL).toHaveBeenCalledTimes(2);
    expect(capturedAudio).not.toBeNull();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
