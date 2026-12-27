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
import { chunkTextForTts, mergeWavChunks, SarvamProductionAdapter } from '../src/core/sarvamSpeechAdapter';
import { BackendTtsProvider, playAudioBytes } from '../src/client/VoicePanel';
import { BrowserMicController } from '../src/client/voiceMicController';
import { handleRequest } from '../src/worker/index';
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
    const sampleBytes = new Uint8Array(48);
    const sampleView = new DataView(sampleBytes.buffer);
    sampleBytes.set([0x52, 0x49, 0x46, 0x46], 0);
    sampleView.setUint32(4, 40, true);
    sampleBytes.set([0x57, 0x41, 0x56, 0x45], 8);
    sampleBytes.set([0x66, 0x6d, 0x74, 0x20], 12);
    sampleView.setUint32(16, 16, true);
    sampleView.setUint16(20, 1, true);
    sampleView.setUint16(22, 1, true);
    sampleView.setUint32(24, 16000, true);
    sampleView.setUint32(28, 32000, true);
    sampleView.setUint16(32, 2, true);
    sampleView.setUint16(34, 16, true);
    sampleBytes.set([0x64, 0x61, 0x74, 0x61], 36);
    sampleView.setUint32(40, 4, true);
    sampleBytes.set([1, 2, 3, 4], 44);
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
    expect(res.audioBytes).toBe(48);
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

  it('chunks responses over 2,500 characters and merges valid WAV responses', async () => {
    const makeWav = (pcm: number[]) => {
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
      return buf;
    };

    const longText = `${'A'.repeat(1800)}. ${'B'.repeat(1800)}.`;
    const chunks = chunkTextForTts(longText, 2500);
    expect(chunks.length).toBe(2);
    expect(chunks[0].length).toBeLessThanOrEqual(2500);
    expect(chunks[1].length).toBeLessThanOrEqual(2500);

    const part1 = Buffer.from(makeWav([1, 2])).toString('base64');
    const part2 = Buffer.from(makeWav([3, 4])).toString('base64');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ audios: [part1] }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ audios: [part2] }) });
    vi.stubGlobal('fetch', fetchMock);

    const adapter = new SarvamProductionAdapter({ apiKey: 'test-key-000', liveEnabled: true });
    const res = await adapter.synthesizeWithProfile(longText, 'en-IN', getAgentVoiceProfile('jarvis'));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res.audioBytes).toBe(44 + 4);
    expect(Array.from(res.audioData!.subarray(44))).toEqual([1, 2, 3, 4]);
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

  it('reconstructs a single valid WAV header when merging multiple WAV chunks', () => {
    const makeWav = (pcm: number[]) => {
      const buf = new Uint8Array(44 + pcm.length);
      const view = new DataView(buf.buffer);
      buf.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
      view.setUint32(4, 36 + pcm.length, true);
      buf.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
      buf.set([0x66, 0x6d, 0x74, 0x20], 12); // fmt
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, 16000, true);
      view.setUint32(28, 32000, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      buf.set([0x64, 0x61, 0x74, 0x61], 36); // data
      view.setUint32(40, pcm.length, true);
      buf.set(pcm, 44);
      return buf;
    };

    const merged = mergeWavChunks([makeWav([1, 2, 3, 4]), makeWav([5, 6])]);
    expect(merged.byteLength).toBe(44 + 6);
    const view = new DataView(merged.buffer, merged.byteOffset, merged.byteLength);
    expect(view.getUint32(4, true)).toBe(44 + 6 - 8);
    expect(view.getUint32(40, true)).toBe(6);
    expect(Array.from(merged.subarray(44))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('registers playback with BrowserMicController so stopPlayback() pauses audio and revokes URL', async () => {
    const createObjectURL = vi.fn().mockReturnValue('blob:barge-in-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });

    const pause = vi.fn();
    vi.stubGlobal(
      'Audio',
      class {
        currentTime = 5;
        onended?: () => void;
        onerror?: () => void;
        pause = pause;
        async play() {
          // Stay playing until interrupted
        }
      }
    );

    const controller = new BrowserMicController();
    await playAudioBytes(new Uint8Array([82, 73, 70, 70]), controller);
    expect(controller.hasActivePlayback()).toBe(true);
    controller.stopPlayback();

    expect(pause).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:barge-in-url');
    expect(controller.hasActivePlayback()).toBe(false);
  });

  it('rejects malformed, truncated, and format-mismatched WAV chunks', () => {
    const makeWav = (pcm: number[], sampleRate = 16000) => {
      const buf = new Uint8Array(44 + pcm.length);
      const view = new DataView(buf.buffer);
      buf.set([0x52, 0x49, 0x46, 0x46], 0);
      view.setUint32(4, 36 + pcm.length, true);
      buf.set([0x57, 0x41, 0x56, 0x45], 8);
      buf.set([0x66, 0x6d, 0x74, 0x20], 12);
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      buf.set([0x64, 0x61, 0x74, 0x61], 36);
      view.setUint32(40, pcm.length, true);
      buf.set(pcm, 44);
      return buf;
    };

    expect(() => mergeWavChunks([new Uint8Array([1, 2, 3, 4])])).toThrow(/RIFF\/WAVE/);

    const truncated = makeWav([1, 2, 3, 4]).slice(0, 45);
    expect(() => mergeWavChunks([truncated])).toThrow(/RIFF size mismatch|truncated/);

    expect(() => mergeWavChunks([makeWav([1, 2], 16000), makeWav([3, 4], 24000)])).toThrow(/format mismatch/);
  });

  it('unregisters playback handle from BrowserMicController on natural completion', async () => {
    vi.stubGlobal('URL', { createObjectURL: vi.fn().mockReturnValue('blob:done-url'), revokeObjectURL: vi.fn() });
    vi.stubGlobal(
      'Audio',
      class {
        onended?: () => void;
        onerror?: () => void;
        async play() {
          this.onended?.();
        }
      }
    );

    const controller = new BrowserMicController();
    await playAudioBytes(new Uint8Array([82, 73, 70, 70]), controller);
    expect(controller.hasActivePlayback()).toBe(false);
  });

  it('enforces auth, config, cost guard, and mocked synthesis on POST /api/voice/tts', async () => {
    const unauthRes = await handleRequest(
      new Request('https://example.com/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ text: 'Hello' }),
      }),
      { AEGIS_ENV: 'production', AUTH_MODE: 'cloudflare_access' }
    );
    expect(unauthRes.status).toBe(401);

    const unconfiguredRes = await handleRequest(
      new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ text: 'Hello', agentId: 'jarvis' }),
      }),
      { AEGIS_ENV: 'development', AUTH_MODE: 'development', CF_ACCESS_OWNER_EMAIL: 'owner@localhost' }
    );
    expect(unconfiguredRes.status).toBe(503);

    const oversizedRes = await handleRequest(
      new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ text: 'A'.repeat(7501) }),
      }),
      { AEGIS_ENV: 'development', AUTH_MODE: 'development', CF_ACCESS_OWNER_EMAIL: 'owner@localhost' }
    );
    expect(oversizedRes.status).toBe(413);

    const badAgentRes = await handleRequest(
      new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ text: 'Hello', agentId: 'unknown_agent' }),
      }),
      { AEGIS_ENV: 'development', AUTH_MODE: 'development', CF_ACCESS_OWNER_EMAIL: 'owner@localhost' }
    );
    expect(badAgentRes.status).toBe(400);

    const validWav = new Uint8Array(48);
    const wavView = new DataView(validWav.buffer);
    validWav.set([0x52, 0x49, 0x46, 0x46], 0);
    wavView.setUint32(4, 40, true);
    validWav.set([0x57, 0x41, 0x56, 0x45], 8);
    validWav.set([0x66, 0x6d, 0x74, 0x20], 12);
    wavView.setUint32(16, 16, true);
    wavView.setUint16(20, 1, true);
    wavView.setUint16(22, 1, true);
    wavView.setUint32(24, 16000, true);
    wavView.setUint32(28, 32000, true);
    wavView.setUint16(32, 2, true);
    wavView.setUint16(34, 16, true);
    validWav.set([0x64, 0x61, 0x74, 0x61], 36);
    wavView.setUint32(40, 4, true);
    validWav.set([1, 2, 3, 4], 44);
    const wavB64 = Buffer.from(validWav).toString('base64');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ audios: [wavB64] }),
      })
    );

    const okRes = await handleRequest(
      new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ text: 'Hello', language: 'en-IN', agentId: 'jarvis' }),
      }),
      {
        AEGIS_ENV: 'development',
        AUTH_MODE: 'development',
        CF_ACCESS_OWNER_EMAIL: 'owner@localhost',
        SARVAM_API_KEY: 'test-key-000',
        VOICE_LIVE_PROVIDER_TESTS: 'true',
      }
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get('Content-Type')).toBe('audio/wav');
    expect(okRes.headers.get('X-AEGIS-Speaker')).toBe('simran_en_customer');
    expect(new Uint8Array(await okRes.arrayBuffer())).toEqual(validWav);

    const abortedController = new AbortController();
    abortedController.abort();
    const cancelledRes = await handleRequest(
      new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ text: 'Hello', language: 'en-IN', agentId: 'jarvis' }),
        signal: abortedController.signal,
      }),
      {
        AEGIS_ENV: 'development',
        AUTH_MODE: 'development',
        SARVAM_API_KEY: 'test-key-000',
        VOICE_LIVE_PROVIDER_TESTS: 'true',
      }
    );
    expect(cancelledRes.status).toBe(499);
  });

  it('aborts in-flight BackendTtsProvider fetch and stops multi-chunk Sarvam synthesis on AbortSignal', async () => {
    let capturedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const backend = new BackendTtsProvider('/api/voice/tts');
    const session = new VoiceSessionManager(new MockSpeechProvider(), backend);
    const ac = new AbortController();

    const pending = session.speakResponse('Hello', 'en-IN', 'jarvis', ac.signal);
    ac.abort();
    const cancelledResult = await pending;
    expect(cancelledResult.cancelled).toBe(true);
    expect(capturedSignal?.aborted).toBe(true);
    expect(session.isSpeaking()).toBe(false);

    const multiChunkAc = new AbortController();
    const validWav = new Uint8Array(48);
    const wavView = new DataView(validWav.buffer);
    validWav.set([0x52, 0x49, 0x46, 0x46], 0);
    wavView.setUint32(4, 40, true);
    validWav.set([0x57, 0x41, 0x56, 0x45], 8);
    validWav.set([0x66, 0x6d, 0x74, 0x20], 12);
    wavView.setUint32(16, 16, true);
    wavView.setUint16(20, 1, true);
    wavView.setUint16(22, 1, true);
    wavView.setUint32(24, 16000, true);
    wavView.setUint32(28, 32000, true);
    wavView.setUint16(32, 2, true);
    wavView.setUint16(34, 16, true);
    validWav.set([0x64, 0x61, 0x74, 0x61], 36);
    wavView.setUint32(40, 4, true);
    validWav.set([1, 2, 3, 4], 44);
    const wavB64 = Buffer.from(validWav).toString('base64');

    const chunkFetchMock = vi.fn().mockImplementationOnce(async () => {
      multiChunkAc.abort();
      return { ok: true, status: 200, json: async () => ({ audios: [wavB64] }) };
    });
    vi.stubGlobal('fetch', chunkFetchMock);

    const adapter = new SarvamProductionAdapter({ apiKey: 'test-key-000', liveEnabled: true });
    const longText = `${'A'.repeat(1800)}. ${'B'.repeat(1800)}.`;
    const chunkRes = await adapter.synthesizeWithProfile(
      longText,
      'en-IN',
      getAgentVoiceProfile('jarvis'),
      multiChunkAc.signal
    );
    expect(chunkFetchMock).toHaveBeenCalledTimes(1);
    expect(chunkRes.cancelled).toBe(true);
  });

  it('rejects WAV chunks with bad RIFF size, bad blockAlign, unsupported encoding, or misaligned PCM', () => {
    const makeWav = (pcmLength: number) => {
      const buf = new Uint8Array(44 + pcmLength);
      const view = new DataView(buf.buffer);
      buf.set([0x52, 0x49, 0x46, 0x46], 0);
      view.setUint32(4, 36 + pcmLength, true);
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
      view.setUint32(40, pcmLength, true);
      return buf;
    };

    const badRiffSize = makeWav(4);
    new DataView(badRiffSize.buffer).setUint32(4, 999, true);
    expect(() => mergeWavChunks([badRiffSize])).toThrow(/RIFF size mismatch/);

    const badBlockAlign = makeWav(4);
    new DataView(badBlockAlign.buffer).setUint16(32, 4, true);
    expect(() => mergeWavChunks([badBlockAlign])).toThrow(/blockAlign or byteRate/);

    const badEncoding = makeWav(4);
    new DataView(badEncoding.buffer).setUint16(20, 7, true);
    expect(() => mergeWavChunks([badEncoding])).toThrow(/unsupported audio encoding/);

    const misalignedPcm = makeWav(3);
    expect(() => mergeWavChunks([misalignedPcm])).toThrow(/incomplete padding byte|blockAlign/);
  });

  it('cancels an in-flight upstream Sarvam fetch when the live Worker request aborts', async () => {
    let upstreamSignal: AbortSignal | undefined;
    let notifyFetchStarted!: () => void;
    const fetchStarted = new Promise<void>((r) => {
      notifyFetchStarted = r;
    });

    const upstreamFetch = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      upstreamSignal = init?.signal ?? undefined;
      notifyFetchStarted();
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });
    vi.stubGlobal('fetch', upstreamFetch);

    const liveController = new AbortController();
    const resPromise = handleRequest(
      new Request('http://localhost/api/voice/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-aegis-dev-user': 'local-owner' },
        body: JSON.stringify({ text: 'Hello', language: 'en-IN', agentId: 'jarvis' }),
        signal: liveController.signal,
      }),
      {
        AEGIS_ENV: 'development',
        AUTH_MODE: 'development',
        SARVAM_API_KEY: 'test-key-000',
        VOICE_LIVE_PROVIDER_TESTS: 'true',
      }
    );

    await fetchStarted;
    liveController.abort();
    const res = await resPromise;
    expect(res.status).toBe(499);
    expect(upstreamSignal?.aborted).toBe(true);
  });

  it('returns cancelled: true when abort happens during response arrayBuffer() read', async () => {
    const ac = new AbortController();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: () => {
          ac.abort();
          const err = new Error('Body read aborted');
          err.name = 'AbortError';
          return Promise.reject(err);
        },
      })
    );

    const backend = new BackendTtsProvider('/api/voice/tts');
    const session = new VoiceSessionManager(new MockSpeechProvider(), backend);
    const result = await session.speakResponse('Hello', 'en-IN', 'jarvis', ac.signal);

    expect(result.cancelled).toBe(true);
    expect(result.audioBytes).toBe(0);
    expect(session.isSpeaking()).toBe(false);
  });

  it('rejects trailing malformed WAV bytes, data-before-fmt, and merges odd-sized PCM with padding', () => {
    const make8BitWav = (pcm: number[]) => {
      const pad = pcm.length % 2;
      const buf = new Uint8Array(44 + pcm.length + pad);
      const view = new DataView(buf.buffer);
      buf.set([0x52, 0x49, 0x46, 0x46], 0);
      view.setUint32(4, 36 + pcm.length + pad, true);
      buf.set([0x57, 0x41, 0x56, 0x45], 8);
      buf.set([0x66, 0x6d, 0x74, 0x20], 12);
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, 16000, true);
      view.setUint32(28, 16000, true);
      view.setUint16(32, 1, true);
      view.setUint16(34, 8, true);
      buf.set([0x64, 0x61, 0x74, 0x61], 36);
      view.setUint32(40, pcm.length, true);
      buf.set(pcm, 44);
      return buf;
    };

    const withTrailing = new Uint8Array(44 + 4 + 3);
    withTrailing.set(make8BitWav([1, 2, 3, 4]), 0);
    new DataView(withTrailing.buffer).setUint32(4, withTrailing.byteLength - 8, true);
    expect(() => mergeWavChunks([withTrailing])).toThrow(/trailing malformed bytes/);

    const dataBeforeFmt = new Uint8Array(48);
    const dv = new DataView(dataBeforeFmt.buffer);
    dataBeforeFmt.set([0x52, 0x49, 0x46, 0x46], 0);
    dv.setUint32(4, 40, true);
    dataBeforeFmt.set([0x57, 0x41, 0x56, 0x45], 8);
    dataBeforeFmt.set([0x64, 0x61, 0x74, 0x61], 12);
    dv.setUint32(16, 0, true);
    dataBeforeFmt.set([0x66, 0x6d, 0x74, 0x20], 20);
    dv.setUint32(24, 16, true);
    expect(() => mergeWavChunks([dataBeforeFmt])).toThrow(/data subchunk before fmt/);

    const mergedOdd = mergeWavChunks([make8BitWav([10, 20]), make8BitWav([30])]);
    expect(mergedOdd.byteLength).toBe(44 + 3 + 1);
    const mergedView = new DataView(mergedOdd.buffer);
    expect(mergedView.getUint32(4, true)).toBe(44 + 3 + 1 - 8);
    expect(mergedView.getUint32(40, true)).toBe(3);
    expect(Array.from(mergedOdd.subarray(44, 47))).toEqual([10, 20, 30]);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
