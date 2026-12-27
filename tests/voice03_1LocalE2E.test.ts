/**
 * AEGIS VOICE-03.1 — Local Mock-Server E2E & Failure Matrix Tests
 */
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SarvamProductionAdapter } from '../src/core/sarvamSpeechAdapter';
import { VoiceSessionManager } from '../src/core/voiceSessionManager';
import type { SupportedVoiceLanguage } from '../src/core/voiceIntentRouter';

describe('VOICE-03.1: Local Mock-Server Sarvam STT/TTS E2E & Failure Matrix', () => {
  let server: http.Server;
  let baseUrl = '';
  let nextStatus = 200;
  let nextTranscript = 'Find pizza places near me';
  let nextLang: SupportedVoiceLanguage = 'en-IN';

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (nextStatus !== 200) {
        res.writeHead(nextStatus, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `Simulated HTTP ${nextStatus}` }));
        return;
      }
      if (req.url === '/speech-to-text') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ transcript: nextTranscript, language_code: nextLang }));
        return;
      }
      if (req.url === '/text-to-speech') {
        const wav = new Uint8Array(48);
        const view = new DataView(wav.buffer);
        wav.set([0x52, 0x49, 0x46, 0x46], 0);
        view.setUint32(4, 40, true);
        wav.set([0x57, 0x41, 0x56, 0x45], 8);
        wav.set([0x66, 0x6d, 0x74, 0x20], 12);
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true);
        view.setUint16(22, 1, true);
        view.setUint32(24, 16000, true);
        view.setUint32(28, 32000, true);
        view.setUint16(32, 2, true);
        view.setUint16(34, 16, true);
        wav.set([0x64, 0x61, 0x74, 0x61], 36);
        view.setUint32(40, 4, true);
        wav.set([1, 2, 3, 4], 44);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ audios: [Buffer.from(wav).toString('base64')] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('completes te-IN, hi-IN, and en-IN turns through VoiceSessionManager + mock Sarvam server', async () => {
    const adapter = new SarvamProductionAdapter({
      apiKey: 'mock-local-key',
      liveEnabled: true,
      sttEndpoint: `${baseUrl}/speech-to-text`,
      ttsEndpoint: `${baseUrl}/text-to-speech`,
    });
    const session = new VoiceSessionManager(adapter, adapter);

    for (const [lang, text] of [
      ['te-IN', 'నా దగ్గర మంచి బిర్యానీ రెస్టారెంట్ ఎక్కడ ఉంది?'],
      ['hi-IN', 'आसपास कोई मेडिकल स्टोर है क्या?'],
      ['en-IN', 'Find pizza places near me'],
    ] as Array<[SupportedVoiceLanguage, string]>) {
      nextStatus = 200;
      nextLang = lang;
      nextTranscript = text;

      const turn = await session.handleUserTurn(new Uint8Array(640), lang);
      expect(turn.activeLanguage).toBe(lang);
      const tts = await session.speakResponse('Okay, searching now.', lang);
      expect(tts.audioBytes).toBeGreaterThan(0);
      expect(tts.cancelled).toBe(false);
    }
  });

  it('classifies HTTP 401, 402, 429, 400 and suppresses duplicate turnIds', async () => {
    const adapter = new SarvamProductionAdapter({
      apiKey: 'mock-local-key',
      liveEnabled: true,
      sttEndpoint: `${baseUrl}/speech-to-text`,
      ttsEndpoint: `${baseUrl}/text-to-speech`,
    });

    for (const [status, code] of [
      [401, /AUTH_FAILED/],
      [402, /INSUFFICIENT_CREDITS/],
      [429, /RATE_LIMITED/],
      [400, /INVALID_AUDIO_FORMAT/],
    ] as Array<[number, RegExp]>) {
      nextStatus = status;
      await expect(adapter.transcribe(new Uint8Array(640), 'en-IN')).rejects.toThrow(code);
    }

    nextStatus = 200;
    await adapter.transcribe(new Uint8Array(640), 'en-IN', 'turn-dedup-1');
    await expect(adapter.transcribe(new Uint8Array(640), 'en-IN', 'turn-dedup-1')).rejects.toThrow(/Duplicate/);
  });
});
