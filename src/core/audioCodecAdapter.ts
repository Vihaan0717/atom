/**
 * AEGIS VOICE-02.1 — Typed Audio Frame & Codec Boundary
 * Prevents arbitrary audio bytes under assumed codecs.
 */

export type AudioEncoding = 'pcm_s16le' | 'mulaw' | 'alaw';
export type SupportedSampleRate = 8000 | 16000 | 48000;

export interface AudioFrame {
  sessionId: string;
  turnId: string;
  sequenceNumber: number;
  encoding: AudioEncoding;
  sampleRate: SupportedSampleRate;
  channels: 1 | 2;
  durationMs: number;
  payload: Uint8Array;
}

export class AudioCodecValidator {
  private static readonly MAX_FRAME_BYTES = 65536; // 64 KB cap per frame

  public static validateFrame(frame: AudioFrame): { valid: boolean; reason?: string } {
    if (!frame.sessionId || !frame.turnId) {
      return { valid: false, reason: 'Missing sessionId or turnId.' };
    }
    if (!['pcm_s16le', 'mulaw', 'alaw'].includes(frame.encoding)) {
      return { valid: false, reason: `Unsupported encoding: ${frame.encoding}` };
    }
    if (![8000, 16000, 48000].includes(frame.sampleRate)) {
      return { valid: false, reason: `Unsupported sampleRate: ${frame.sampleRate}` };
    }
    if (frame.payload.byteLength === 0 || frame.payload.byteLength > this.MAX_FRAME_BYTES) {
      return { valid: false, reason: `Invalid payload size: ${frame.payload.byteLength} bytes.` };
    }
    if (frame.encoding === 'pcm_s16le' && frame.payload.byteLength % 2 !== 0) {
      return { valid: false, reason: 'PCM_S16LE frame byteLength must be even.' };
    }
    return { valid: true };
  }
}

/**
 * Deterministic Audio Converter: Float32Array -> PCM16LE and anti-aliased downsampling.
 */
export class AudioConverter {
  public static float32ToPcm16Le(samples: Float32Array): Uint8Array {
    const out = new Uint8Array(samples.length * 2);
    const view = new DataView(out.buffer);
    for (let i = 0; i < samples.length; i++) {
      const raw = samples[i];
      const safe = Number.isFinite(raw) ? raw : 0;
      const clamped = Math.max(-1, Math.min(1, safe));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(i * 2, Math.round(int16), true);
    }
    return out;
  }

  public static downsamplePcm16Le(pcm16: Uint8Array, fromRate: number, toRate: 16000 | 8000): Uint8Array {
    if (pcm16.byteLength < 2) return new Uint8Array(0);
    if (fromRate === toRate) return pcm16;
    if (fromRate < toRate || !Number.isFinite(fromRate) || fromRate <= 0) {
      throw new Error(`Invalid sample rate conversion from ${fromRate} to ${toRate}.`);
    }

    const inSamples = Math.floor(pcm16.byteLength / 2);
    const ratio = fromRate / toRate;
    const outSamples = Math.floor(inSamples / ratio);
    if (outSamples === 0) return new Uint8Array(0);

    const inView = new DataView(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    const input = new Float64Array(inSamples);
    for (let i = 0; i < inSamples; i++) {
      input[i] = inView.getInt16(i * 2, true);
    }

    // 15-tap Hamming-windowed sinc low-pass filter (cutoff at 0.45 * toRate)
    const halfTaps = 7;
    const fc = (0.45 * toRate) / fromRate;
    const kernel = new Float64Array(halfTaps * 2 + 1);
    let kernelSum = 0;
    for (let k = -halfTaps; k <= halfTaps; k++) {
      const idx = k + halfTaps;
      const sinc = k === 0 ? 2 * Math.PI * fc : Math.sin(2 * Math.PI * fc * k) / k;
      const window = 0.54 - 0.46 * Math.cos((2 * Math.PI * idx) / (halfTaps * 2));
      kernel[idx] = sinc * window;
      kernelSum += kernel[idx];
    }
    for (let i = 0; i < kernel.length; i++) kernel[i] /= kernelSum;

    const out = new Uint8Array(outSamples * 2);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < outSamples; i++) {
      const center = Math.min(inSamples - 1, Math.floor(i * ratio));
      let acc = 0;
      for (let k = -halfTaps; k <= halfTaps; k++) {
        const sIdx = Math.max(0, Math.min(inSamples - 1, center + k));
        acc += input[sIdx] * kernel[k + halfTaps];
      }
      const clamped = Math.max(-32768, Math.min(32767, Math.round(acc)));
      outView.setInt16(i * 2, clamped, true);
    }
    return out;
  }
}
