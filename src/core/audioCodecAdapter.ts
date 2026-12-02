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
