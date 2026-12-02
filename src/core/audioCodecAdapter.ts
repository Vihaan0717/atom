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
 * Deterministic Audio Converter: Float32Array -> PCM16LE and integer/linear downsampling.
 */
export class AudioConverter {
  public static float32ToPcm16Le(samples: Float32Array): Uint8Array {
    const out = new Uint8Array(samples.length * 2);
    const view = new DataView(out.buffer);
    for (let i = 0; i < samples.length; i++) {
      const clamped = Math.max(-1, Math.min(1, samples[i]));
      const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      view.setInt16(i * 2, Math.round(int16), true);
    }
    return out;
  }

  public static downsamplePcm16Le(pcm16: Uint8Array, fromRate: number, toRate: 16000 | 8000): Uint8Array {
    if (fromRate === toRate) return pcm16;
    if (fromRate < toRate) {
      throw new Error(`Upsampling from ${fromRate} to ${toRate} is not supported.`);
    }
    const inSamples = Math.floor(pcm16.byteLength / 2);
    const ratio = fromRate / toRate;
    const outSamples = Math.floor(inSamples / ratio);
    const inView = new DataView(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
    const out = new Uint8Array(outSamples * 2);
    const outView = new DataView(out.buffer);

    for (let i = 0; i < outSamples; i++) {
      const srcIdx = Math.min(inSamples - 1, Math.floor(i * ratio));
      outView.setInt16(i * 2, inView.getInt16(srcIdx * 2, true), true);
    }
    return out;
  }
}
