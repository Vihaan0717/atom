/**
 * AEGIS VOICE-02.3 — Audio Quality (Anti-Aliased Resampling) & Signal Tests
 */
import { describe, expect, it } from 'vitest';
import { AudioConverter } from '../src/core/audioCodecAdapter';

function rmsPcm16(pcm16: Uint8Array): number {
  const n = Math.floor(pcm16.byteLength / 2);
  if (n === 0) return 0;
  const view = new DataView(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = view.getInt16(i * 2, true);
    sumSq += v * v;
  }
  return Math.sqrt(sumSq / n);
}

describe('VOICE-02.3: AudioConverter Signal Quality & Edge Cases', () => {
  it('handles silence, full-scale clipping, NaN, and Infinity safely', () => {
    const input = new Float32Array([0, 1.5, -1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]);
    const pcm = AudioConverter.float32ToPcm16Le(input);
    const view = new DataView(pcm.buffer);

    expect(view.getInt16(0, true)).toBe(0);
    expect(view.getInt16(2, true)).toBe(32767);
    expect(view.getInt16(4, true)).toBe(-32768);
    expect(view.getInt16(6, true)).toBe(0); // NaN -> 0
    expect(view.getInt16(8, true)).toBe(0); // +Inf -> 0
    expect(view.getInt16(10, true)).toBe(0); // -Inf -> 0
  });

  it('preserves 500Hz sine wave and attenuates 12kHz above-Nyquist tone when downsampling 48kHz -> 16kHz', () => {
    const sr = 48000;
    const len = 4800; // 100ms
    const lowFreq = new Float32Array(len);
    const highFreq = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      lowFreq[i] = 0.5 * Math.sin((2 * Math.PI * 500 * i) / sr);
      highFreq[i] = 0.5 * Math.sin((2 * Math.PI * 12000 * i) / sr);
    }

    const lowDown = AudioConverter.downsamplePcm16Le(AudioConverter.float32ToPcm16Le(lowFreq), 48000, 16000);
    const highDown = AudioConverter.downsamplePcm16Le(AudioConverter.float32ToPcm16Le(highFreq), 48000, 16000);

    expect(lowDown.byteLength).toBe(3200); // 1600 samples * 2 bytes
    expect(rmsPcm16(lowDown)).toBeGreaterThan(8000);
    expect(rmsPcm16(highDown)).toBeLessThan(rmsPcm16(lowDown) * 0.25); // Strong attenuation above Nyquist (8kHz)
  });

  it('supports 48kHz -> 8kHz downsampling and empty buffers safely', () => {
    expect(AudioConverter.downsamplePcm16Le(new Uint8Array(0), 48000, 8000).byteLength).toBe(0);
    const tone = new Float32Array(4800).fill(0.25);
    const out8k = AudioConverter.downsamplePcm16Le(AudioConverter.float32ToPcm16Le(tone), 48000, 8000);
    expect(out8k.byteLength).toBe(1600); // 800 samples * 2 bytes
  });
});
