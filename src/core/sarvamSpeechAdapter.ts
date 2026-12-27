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
        throw new SarvamProviderError('NETWORK_ERROR', (err as Error).message);
      });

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
  if (parts.length === 0) return new Uint8Array(0);
  if (parts.length === 1) return parts[0];

  const first = parts[0];
  if (!isRiffWave(first)) {
    const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
    return concatUint8Arrays(parts, total);
  }

  const firstData = extractWavDataChunk(first);
  if (!firstData) {
    const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
    return concatUint8Arrays(parts, total);
  }

  const headerTemplate = first.slice(0, firstData.dataOffset);
  const dataSlices: Uint8Array[] = [firstData.pcmData];
  let totalDataBytes = firstData.pcmData.byteLength;

  for (let i = 1; i < parts.length; i++) {
    const next = parts[i];
    const nextData = isRiffWave(next) ? extractWavDataChunk(next) : null;
    const pcm = nextData ? nextData.pcmData : next;
    dataSlices.push(pcm);
    totalDataBytes += pcm.byteLength;
  }

  const merged = new Uint8Array(headerTemplate.byteLength + totalDataBytes);
  merged.set(headerTemplate, 0);
  let offset = headerTemplate.byteLength;
  for (const slice of dataSlices) {
    merged.set(slice, offset);
    offset += slice.byteLength;
  }

  const view = new DataView(merged.buffer, merged.byteOffset, merged.byteLength);
  // RIFF ChunkSize = total file size - 8 bytes
  view.setUint32(4, merged.byteLength - 8, true);
  // data Subchunk2Size at dataOffset - 4
  view.setUint32(firstData.dataOffset - 4, totalDataBytes, true);
  return merged;
}

function isRiffWave(buf: Uint8Array): boolean {
  return (
    buf.byteLength >= 44 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && // RIFF
    buf[8] === 0x57 && buf[9] === 0x41 && buf[10] === 0x56 && buf[11] === 0x45 // WAVE
  );
}

function extractWavDataChunk(buf: Uint8Array): { dataOffset: number; pcmData: Uint8Array } | null {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let offset = 12;
  while (offset + 8 <= buf.byteLength) {
    const id =
      String.fromCharCode(buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]);
    const size = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (id === 'data') {
      const dataEnd = Math.min(buf.byteLength, dataStart + size);
      return { dataOffset: dataStart, pcmData: buf.subarray(dataStart, dataEnd) };
    }
    offset = dataStart + size + (size % 2);
  }
  return null;
}

function concatUint8Arrays(parts: Uint8Array[], totalBytes: number): Uint8Array {
  if (parts.length === 1) return parts[0];
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of parts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return merged;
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
