/**
 * AEGIS VOICE-03 — Sarvam AI Speech Recognition (saaras:v4) & Synthesis (bulbul:v4-flash)
 * Server-side adapter with fail-closed cost/credential gates, error classification,
 * duplicate transcript prevention, and AbortSignal cancellation.
 */
import type { SpeechToTextProvider, TextToSpeechProvider } from './voiceSessionManager';
import type { SupportedVoiceLanguage } from './voiceIntentRouter';
import {
  getAgentSpeakerForLanguage,
  mapPitchToSarvam,
  mapRateToSarvamPace,
  type AgentVoiceProfile,
} from './agentVoiceProfiles';

export type SarvamErrorCode =
  | 'CREDENTIALS_MISSING'
  | 'LIVE_PROVIDER_DISABLED'
  | 'AUTH_FAILED'
  | 'INSUFFICIENT_CREDITS'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'INVALID_AUDIO_FORMAT'
  | 'UNSUPPORTED_LANGUAGE'
  | 'PROVIDER_ERROR';

export class SarvamProviderError extends Error {
  constructor(
    public readonly code: SarvamErrorCode,
    message: string
  ) {
    super(`${code}: ${message}`);
    this.name = 'SarvamProviderError';
  }
}

export interface SarvamConfig {
  apiKey?: string;
  liveEnabled?: boolean;
  sttEndpoint?: string;
  ttsEndpoint?: string;
}

const SUPPORTED_LANGUAGES = new Set<SupportedVoiceLanguage>(['te-IN', 'hi-IN', 'en-IN']);

export class SarvamProductionAdapter implements SpeechToTextProvider, TextToSpeechProvider {
  readonly providerId = 'sarvam_saaras_v4_bulbul_v4_flash';
  private seenTurnIds = new Set<string>();

  constructor(private readonly config: SarvamConfig = {}) {}

  private assertAuthorized(language: SupportedVoiceLanguage): void {
    if (!SUPPORTED_LANGUAGES.has(language)) {
      throw new SarvamProviderError('UNSUPPORTED_LANGUAGE', `Language '${language}' is not supported.`);
    }
    if (!this.config.liveEnabled) {
      throw new SarvamProviderError('LIVE_PROVIDER_DISABLED', 'VOICE_LIVE_PROVIDER_TESTS is not enabled.');
    }
    if (!this.config.apiKey) {
      throw new SarvamProviderError('CREDENTIALS_MISSING', 'SARVAM_API_KEY is not configured.');
    }
  }

  public static classifyHttpStatus(status: number): SarvamErrorCode {
    if (status === 401 || status === 403) return 'AUTH_FAILED';
    if (status === 402) return 'INSUFFICIENT_CREDITS';
    if (status === 429) return 'RATE_LIMITED';
    if (status === 400 || status === 415) return 'INVALID_AUDIO_FORMAT';
    return 'PROVIDER_ERROR';
  }

  public async transcribe(
    audioChunk: Uint8Array | string,
    languageHint: SupportedVoiceLanguage = 'en-IN',
    turnId?: string,
    signal?: AbortSignal
  ): Promise<{ text: string; detectedLanguage: SupportedVoiceLanguage; confidence: number }> {
    this.assertAuthorized(languageHint);
    if (signal?.aborted) {
      throw new SarvamProviderError('PROVIDER_ERROR', 'Transcription aborted.');
    }
    if (turnId && this.seenTurnIds.has(turnId)) {
      throw new SarvamProviderError('PROVIDER_ERROR', `Duplicate transcript turn '${turnId}' suppressed.`);
    }
    if (typeof audioChunk !== 'string' && audioChunk.byteLength === 0) {
      throw new SarvamProviderError('INVALID_AUDIO_FORMAT', 'Empty audio buffer.');
    }
    if (turnId) this.seenTurnIds.add(turnId);

    const endpoint = this.config.sttEndpoint ?? 'https://api.sarvam.ai/speech-to-text';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'api-subscription-key': this.config.apiKey!,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'saaras:v4',
        language_code: languageHint,
      }),
      signal,
    }).catch((err) => {
      throw new SarvamProviderError('NETWORK_ERROR', (err as Error).message);
    });

    if (!res.ok) {
      throw new SarvamProviderError(SarvamProductionAdapter.classifyHttpStatus(res.status), `HTTP ${res.status}`);
    }

    const data = (await res.json()) as { transcript?: string; language_code?: SupportedVoiceLanguage };
    return {
      text: data.transcript ?? '',
      detectedLanguage: data.language_code ?? languageHint,
      confidence: 0.95,
    };
  }

  public async synthesize(
    text: string,
    language: SupportedVoiceLanguage = 'en-IN',
    signal?: AbortSignal
  ): Promise<{ audioBytes: number; durationMs: number; cancelled: boolean; speakerHint?: string; audioData?: Uint8Array }> {
    return this.synthesizeWithProfile(text, language, undefined, signal);
  }

  public async synthesizeWithProfile(
    text: string,
    language: SupportedVoiceLanguage = 'en-IN',
    voiceProfile?: AgentVoiceProfile,
    signal?: AbortSignal
  ): Promise<{ audioBytes: number; durationMs: number; cancelled: boolean; speakerHint?: string; audioData?: Uint8Array }> {
    this.assertAuthorized(language);
    if (signal?.aborted) {
      return { audioBytes: 0, durationMs: 0, cancelled: true };
    }

    const speaker = voiceProfile
      ? getAgentSpeakerForLanguage(voiceProfile.agentId, language)
      : 'simran_en_customer';
    const pitch = voiceProfile ? mapPitchToSarvam(voiceProfile.pitch) : 0;
    const pace = voiceProfile ? mapRateToSarvamPace(voiceProfile.rate) : 1.0;

    const endpoint = this.config.ttsEndpoint ?? 'https://api.sarvam.ai/text-to-speech';
    const chunks = chunkTextForTts(text, 2500);
    const audioParts: Uint8Array[] = [];
    let totalBytes = 0;

    for (const chunk of chunks) {
      if (signal?.aborted) {
        return { audioBytes: 0, durationMs: 0, cancelled: true };
      }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'api-subscription-key': this.config.apiKey!,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: 'bulbul:v4-flash',
          language_code: language,
          speaker,
          pitch,
          pace,
          text: chunk,
        }),
        signal,
      }).catch((err) => {
        if (signal?.aborted || (err as Error).name === 'AbortError') {
          return null;
        }
        throw new SarvamProviderError('NETWORK_ERROR', (err as Error).message);
      });

      if (!res) {
        return { audioBytes: 0, durationMs: 0, cancelled: true };
      }

      if (!res.ok) {
        throw new SarvamProviderError(SarvamProductionAdapter.classifyHttpStatus(res.status), `HTTP ${res.status}`);
      }

      const data = (await res.json()) as { audios?: string[] };
      const b64 = data.audios?.[0] ?? '';
      const part = decodeBase64Audio(b64);
      audioParts.push(part);
      totalBytes += part.byteLength;
    }

    const audioData = mergeWavChunks(audioParts);
    return {
      audioBytes: audioData.byteLength,
      durationMs: Math.max(200, text.length * 40),
      cancelled: false,
      speakerHint: speaker,
      audioData,
    };
  }
}

export function chunkTextForTts(text: string, maxChars = 2500): string[] {
  if (text.length <= maxChars) return [text];
  const sentences = text.split(/(?<=[.!?।])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      for (let i = 0; i < sentence.length; i += maxChars) {
        chunks.push(sentence.slice(i, i + maxChars));
      }
      continue;
    }
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > maxChars) {
      chunks.push(current);
      current = sentence;
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function mergeWavChunks(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 0) {
    throw new SarvamProviderError('INVALID_AUDIO_FORMAT', 'No WAV chunks provided.');
  }

  const parsed = parts.map((part, index) => parseWavChunk(part, index));
  if (parsed.length === 1) return parts[0];

  const first = parsed[0];
  let totalDataBytes = first.pcmData.byteLength;

  for (let i = 1; i < parsed.length; i++) {
    const next = parsed[i];
    if (
      next.fmt.audioFormat !== first.fmt.audioFormat ||
      next.fmt.numChannels !== first.fmt.numChannels ||
      next.fmt.sampleRate !== first.fmt.sampleRate ||
      next.fmt.bitsPerSample !== first.fmt.bitsPerSample
    ) {
      throw new SarvamProviderError(
        'INVALID_AUDIO_FORMAT',
        `WAV chunk ${i} format mismatch (expected ${first.fmt.sampleRate}Hz/${first.fmt.numChannels}ch/${first.fmt.bitsPerSample}bit).`
      );
    }
    totalDataBytes += next.pcmData.byteLength;
  }

  const headerTemplate = parts[0].slice(0, first.dataOffset);
  const padByte = totalDataBytes % 2;
  const merged = new Uint8Array(headerTemplate.byteLength + totalDataBytes + padByte);
  merged.set(headerTemplate, 0);
  let offset = headerTemplate.byteLength;
  for (const chunk of parsed) {
    merged.set(chunk.pcmData, offset);
    offset += chunk.pcmData.byteLength;
  }

  const view = new DataView(merged.buffer, merged.byteOffset, merged.byteLength);
  view.setUint32(4, merged.byteLength - 8, true);
  view.setUint32(first.dataOffset - 4, totalDataBytes, true);
  return merged;
}

interface ParsedWav {
  fmt: {
    audioFormat: number;
    numChannels: number;
    sampleRate: number;
    bitsPerSample: number;
  };
  dataOffset: number;
  pcmData: Uint8Array;
}

function parseWavChunk(buf: Uint8Array, index: number): ParsedWav {
  if (!isRiffWave(buf)) {
    throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} is missing RIFF/WAVE header.`);
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const declaredRiffSize = view.getUint32(4, true);
  if (declaredRiffSize + 8 !== buf.byteLength) {
    throw new SarvamProviderError(
      'INVALID_AUDIO_FORMAT',
      `WAV chunk ${index} RIFF size mismatch (declared ${declaredRiffSize + 8}, actual ${buf.byteLength}).`
    );
  }

  let offset = 12;
  let fmt: (ParsedWav['fmt'] & { blockAlign: number; byteRate: number }) | null = null;
  let dataOffset = -1;
  let pcmData: Uint8Array | null = null;

  while (offset + 8 <= buf.byteLength) {
    const id = String.fromCharCode(buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]);
    const size = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (dataStart + size > buf.byteLength) {
      throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has truncated '${id}' subchunk.`);
    }
    if (id === 'fmt ') {
      if (fmt) {
        throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has duplicate fmt subchunk.`);
      }
      if (size < 16) {
        throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has invalid fmt subchunk.`);
      }
      const audioFormat = view.getUint16(dataStart, true);
      const numChannels = view.getUint16(dataStart + 2, true);
      const sampleRate = view.getUint32(dataStart + 4, true);
      const byteRate = view.getUint32(dataStart + 8, true);
      const blockAlign = view.getUint16(dataStart + 12, true);
      const bitsPerSample = view.getUint16(dataStart + 14, true);

      if ((audioFormat !== 1 && audioFormat !== 3) || numChannels === 0 || sampleRate === 0) {
        throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has unsupported audio encoding.`);
      }
      if (bitsPerSample === 0 || bitsPerSample % 8 !== 0) {
        throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has invalid bitsPerSample.`);
      }
      const expectedBlockAlign = numChannels * (bitsPerSample / 8);
      const expectedByteRate = sampleRate * expectedBlockAlign;
      if (blockAlign !== expectedBlockAlign || byteRate !== expectedByteRate) {
        throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has inconsistent blockAlign or byteRate.`);
      }
      fmt = { audioFormat, numChannels, sampleRate, bitsPerSample, blockAlign, byteRate };
    } else if (id === 'data') {
      if (!fmt) {
        throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has data subchunk before fmt.`);
      }
      if (pcmData) {
        throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has duplicate data subchunk.`);
      }
      dataOffset = dataStart;
      pcmData = buf.subarray(dataStart, dataStart + size);
    }
    const nextOffset = dataStart + size + (size % 2);
    if (nextOffset > buf.byteLength) {
      throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has incomplete padding byte.`);
    }
    offset = nextOffset;
  }

  if (offset !== buf.byteLength) {
    throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} has trailing malformed bytes.`);
  }

  if (!fmt || dataOffset < 0 || !pcmData) {
    throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} is missing required fmt or data subchunk.`);
  }
  if (pcmData.byteLength % fmt.blockAlign !== 0) {
    throw new SarvamProviderError('INVALID_AUDIO_FORMAT', `WAV chunk ${index} PCM data is not aligned to blockAlign.`);
  }
  return { fmt, dataOffset, pcmData };
}

function isRiffWave(buf: Uint8Array): boolean {
  return (
    buf.byteLength >= 44 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && // RIFF
    buf[8] === 0x57 && buf[9] === 0x41 && buf[10] === 0x56 && buf[11] === 0x45 // WAVE
  );
}

function decodeBase64Audio(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
