/**
 * AEGIS VOICE-02.2 — Audio Conversion, Browser Mic & Barge-In Deterministic Tests
 */
import { describe, expect, it, vi } from 'vitest';
import { AudioConverter, AudioCodecValidator } from '../src/core/audioCodecAdapter';
import { BrowserMicController } from '../src/client/voiceMicController';

describe('VOICE-02.2: AudioConverter (Float32 -> PCM16LE & Downsampling)', () => {
  it('converts Float32Array to PCM16LE and downsamples 48kHz to 16kHz', () => {
    const samples48k = new Float32Array(480); // 10ms at 48kHz
    samples48k.fill(0.5);

    const pcm48k = AudioConverter.float32ToPcm16Le(samples48k);
    expect(pcm48k.byteLength).toBe(960);

    const pcm16k = AudioConverter.downsamplePcm16Le(pcm48k, 48000, 16000);
    expect(pcm16k.byteLength).toBe(320); // 160 samples * 2 bytes

    const check = AudioCodecValidator.validateFrame({
      sessionId: 'sess-mic-1',
      turnId: 'turn-1',
      sequenceNumber: 1,
      encoding: 'pcm_s16le',
      sampleRate: 16000,
      channels: 1,
      durationMs: 10,
      payload: pcm16k,
    });
    expect(check.valid).toBe(true);
  });
});

describe('VOICE-02.2: BrowserMicController Lifecycle & Barge-In', () => {
  it('handles permission granted, stopCapture track cleanup, and real playback barge-in', async () => {
    const stopTrack = vi.fn();
    const mic = new BrowserMicController({
      async getUserMedia() {
        return { getTracks: () => [{ stop: stopTrack }] };
      },
    });

    const stopAudio = vi.fn();
    mic.registerPlayback({ stop: stopAudio });

    // Starting capture must immediately stop active playback (barge-in)
    const started = await mic.startCapture();
    expect(started.ok).toBe(true);
    expect(mic.getState()).toBe('listening');
    expect(stopAudio).toHaveBeenCalledTimes(1);

    mic.stopCapture();
    expect(mic.getState()).toBe('idle');
    expect(stopTrack).toHaveBeenCalledTimes(1);
  });

  it('handles permission denied (NotAllowedError) cleanly', async () => {
    const mic = new BrowserMicController({
      async getUserMedia() {
        const err = new Error('Permission denied');
        err.name = 'NotAllowedError';
        throw err;
      },
    });

    const res = await mic.startCapture();
    expect(res.ok).toBe(false);
    expect(mic.getState()).toBe('denied');
  });

  it('prevents stale microphone sessions from overwriting newer sessions', async () => {
    const staleStop = vi.fn();
    let resolveFirst!: (val: any) => void;
    const mic = new BrowserMicController({
      getUserMedia: () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    });

    const p1 = mic.startCapture();
    mic.cancelCapture(); // increments sessionSeq
    resolveFirst({ getTracks: () => [{ stop: staleStop }] });

    const res1 = await p1;
    expect(res1.ok).toBe(false);
    expect(res1.error).toContain('Stale');
    expect(staleStop).toHaveBeenCalledTimes(1);
  });
});
