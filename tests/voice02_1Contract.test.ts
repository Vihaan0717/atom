/**
 * AEGIS VOICE-02.1 — Audio Codec, Consent Token & Sarvam Fail-Closed Contract Tests
 */
import { describe, expect, it } from 'vitest';
import { AudioCodecValidator } from '../src/core/audioCodecAdapter';
import { ConsentTokenManager } from '../src/core/telephonyProvider';
import { SarvamSpeechAdapter } from '../src/core/voiceSessionManager';

describe('VOICE-02.1: AudioCodecValidator', () => {
  it('accepts valid 16kHz PCM_S16LE frame and rejects invalid frames', () => {
    const valid = AudioCodecValidator.validateFrame({
      sessionId: 'sess-1',
      turnId: 'turn-1',
      sequenceNumber: 1,
      encoding: 'pcm_s16le',
      sampleRate: 16000,
      channels: 1,
      durationMs: 20,
      payload: new Uint8Array(640),
    });
    expect(valid.valid).toBe(true);

    const oddPcm = AudioCodecValidator.validateFrame({
      sessionId: 'sess-1',
      turnId: 'turn-1',
      sequenceNumber: 2,
      encoding: 'pcm_s16le',
      sampleRate: 16000,
      channels: 1,
      durationMs: 20,
      payload: new Uint8Array(641),
    });
    expect(oddPcm.valid).toBe(false);
  });
});

describe('VOICE-02.1: ConsentTokenManager & SarvamSpeechAdapter', () => {
  it('enforces single-use, destination/message binding, and replay denial', () => {
    const mgr = new ConsentTokenManager();
    const token = mgr.issueToken('+919876543210', 'I will be late.');

    // Mismatched destination/message fails
    expect(mgr.consumeToken(token, '+919999999999', 'I will be late.').valid).toBe(false);
    expect(mgr.consumeToken(token, '+919876543210', 'Different message').valid).toBe(false);

    // Exact match succeeds once
    expect(mgr.consumeToken(token, '+919876543210', 'I will be late.').valid).toBe(true);

    // Replay fails
    expect(mgr.consumeToken(token, '+919876543210', 'I will be late.').valid).toBe(false);
  });

  it('fails closed with BLOCKED_CONFIGURATION when Sarvam credentials are absent', async () => {
    const sarvam = new SarvamSpeechAdapter(undefined, false);
    await expect(sarvam.transcribe('hello', 'en-IN')).rejects.toThrow(/BLOCKED_CONFIGURATION/);
    await expect(sarvam.synthesize('hello', 'te-IN')).rejects.toThrow(/BLOCKED_CONFIGURATION/);
  });
});
