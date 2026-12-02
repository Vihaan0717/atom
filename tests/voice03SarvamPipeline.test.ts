/**
 * AEGIS VOICE-03 — Sarvam STT/TTS Contract, Error Classification & Cost/Security Gate Tests
 */
import { describe, expect, it } from 'vitest';
import { SarvamProductionAdapter, SarvamProviderError } from '../src/core/sarvamSpeechAdapter';

describe('VOICE-03: SarvamProductionAdapter Cost, Security & Error Classification', () => {
  it('fails closed with LIVE_PROVIDER_DISABLED when liveEnabled is false', async () => {
    const adapter = new SarvamProductionAdapter({ apiKey: 'test-key', liveEnabled: false });
    await expect(adapter.transcribe(new Uint8Array(640), 'en-IN')).rejects.toThrow(/LIVE_PROVIDER_DISABLED/);
    await expect(adapter.synthesize('Hello', 'te-IN')).rejects.toThrow(/LIVE_PROVIDER_DISABLED/);
  });

  it('fails closed with CREDENTIALS_MISSING when apiKey is absent', async () => {
    const adapter = new SarvamProductionAdapter({ liveEnabled: true });
    await expect(adapter.transcribe(new Uint8Array(640), 'hi-IN')).rejects.toThrow(/CREDENTIALS_MISSING/);
  });

  it('rejects unsupported languages with UNSUPPORTED_LANGUAGE', async () => {
    const adapter = new SarvamProductionAdapter({ apiKey: 'test-key', liveEnabled: true });
    await expect(adapter.transcribe(new Uint8Array(640), 'fr-FR' as any)).rejects.toThrow(/UNSUPPORTED_LANGUAGE/);
  });

  it('classifies HTTP status codes accurately (401, 402, 429, 400, 500)', () => {
    expect(SarvamProductionAdapter.classifyHttpStatus(401)).toBe('AUTH_FAILED');
    expect(SarvamProductionAdapter.classifyHttpStatus(402)).toBe('INSUFFICIENT_CREDITS');
    expect(SarvamProductionAdapter.classifyHttpStatus(429)).toBe('RATE_LIMITED');
    expect(SarvamProductionAdapter.classifyHttpStatus(400)).toBe('INVALID_AUDIO_FORMAT');
    expect(SarvamProductionAdapter.classifyHttpStatus(500)).toBe('PROVIDER_ERROR');
  });

  it('handles AbortSignal cancellation cleanly for TTS synthesis', async () => {
    const adapter = new SarvamProductionAdapter({ apiKey: 'test-key', liveEnabled: true });
    const ac = new AbortController();
    ac.abort();
    const res = await adapter.synthesize('Hello', 'en-IN', ac.signal);
    expect(res.cancelled).toBe(true);
    expect(res.audioBytes).toBe(0);
  });

  it('constructs SarvamProviderError with typed code', () => {
    const err = new SarvamProviderError('RATE_LIMITED', 'Slow down');
    expect(err.code).toBe('RATE_LIMITED');
    expect(err.message).toContain('RATE_LIMITED');
  });
});
