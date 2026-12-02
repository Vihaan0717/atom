/**
 * AEGIS VOICE-02 — Conversational Voice Session Manager
 * Separates ASR (SpeechToTextProvider), TTS (TextToSpeechProvider), and LLM/Intent routing.
 * Supports Telugu (te-IN), Hindi (hi-IN), Indian English (en-IN), turn-taking, and barge-in.
 */
import { VoiceIntentRouter, type IntentRouteResult, type SupportedVoiceLanguage } from './voiceIntentRouter';

export interface SpeechToTextProvider {
  readonly providerId: string;
  transcribe(audioChunk: Uint8Array | string, languageHint?: SupportedVoiceLanguage): Promise<{
    text: string;
    detectedLanguage: SupportedVoiceLanguage;
    confidence: number;
  }>;
}

export interface TextToSpeechProvider {
  readonly providerId: string;
  synthesize(text: string, language: SupportedVoiceLanguage): Promise<{
    audioBytes: number;
    durationMs: number;
    cancelled: boolean;
  }>;
}

export class MockSpeechProvider implements SpeechToTextProvider, TextToSpeechProvider {
  readonly providerId = 'mock_sarvam_compatible';

  async transcribe(audioChunk: Uint8Array | string, languageHint: SupportedVoiceLanguage = 'en-IN') {
    const text = typeof audioChunk === 'string' ? audioChunk : new TextDecoder().decode(audioChunk);
    return {
      text,
      detectedLanguage: languageHint,
      confidence: 0.95,
    };
  }

  async synthesize(text: string, _language: SupportedVoiceLanguage) {
    return {
      audioBytes: text.length * 160,
      durationMs: Math.max(200, text.length * 40),
      cancelled: false,
    };
  }
}

/**
 * Sarvam AI Speech Adapter (saaras:v4 STT / bulbul:v4-flash TTS).
 * Fails closed with BLOCKED_CONFIGURATION unless explicitly enabled and keyed.
 */
export class SarvamSpeechAdapter implements SpeechToTextProvider, TextToSpeechProvider {
  readonly providerId = 'sarvam_saaras_v4_bulbul_v4';

  constructor(
    private readonly apiKey?: string,
    private readonly liveTestsEnabled: boolean = false
  ) {}

  async transcribe(_audioChunk: Uint8Array | string, _languageHint?: SupportedVoiceLanguage): Promise<{
    text: string;
    detectedLanguage: SupportedVoiceLanguage;
    confidence: number;
  }> {
    if (!this.liveTestsEnabled || !this.apiKey) {
      throw new Error('BLOCKED_CONFIGURATION: Sarvam STT requires VOICE_LIVE_PROVIDER_TESTS=true and SARVAM_API_KEY.');
    }
    throw new Error('BLOCKED_CONFIGURATION: Live Sarvam WebSocket streaming requires owner-authorized runtime.');
  }

  async synthesize(_text: string, _language: SupportedVoiceLanguage): Promise<{
    audioBytes: number;
    durationMs: number;
    cancelled: boolean;
  }> {
    if (!this.liveTestsEnabled || !this.apiKey) {
      throw new Error('BLOCKED_CONFIGURATION: Sarvam TTS requires VOICE_LIVE_PROVIDER_TESTS=true and SARVAM_API_KEY.');
    }
    throw new Error('BLOCKED_CONFIGURATION: Live Sarvam TTS requires owner-authorized runtime.');
  }
}

export class VoiceSessionManager {
  private speaking = false;
  private bargeInTriggered = false;
  private activeLanguage: SupportedVoiceLanguage;
  private history: Array<{ role: 'user' | 'assistant'; text: string; language: SupportedVoiceLanguage }> = [];

  constructor(
    private readonly stt: SpeechToTextProvider,
    private readonly tts: TextToSpeechProvider,
    private readonly router: VoiceIntentRouter = new VoiceIntentRouter(),
    initialLanguage: SupportedVoiceLanguage = 'en-IN'
  ) {
    this.activeLanguage = initialLanguage;
  }

  public isSpeaking(): boolean {
    return this.speaking;
  }

  public wasBargeInTriggered(): boolean {
    return this.bargeInTriggered;
  }

  /**
   * Barge-in: immediately halt TTS playback when user speech is detected.
   */
  public interruptSpeaking(): void {
    if (this.speaking) {
      this.speaking = false;
      this.bargeInTriggered = true;
    }
  }

  public getHistory() {
    return [...this.history];
  }

  public async handleUserTurn(audioOrText: Uint8Array | string, languageHint?: SupportedVoiceLanguage): Promise<{
    transcript: string;
    route: IntentRouteResult;
    activeLanguage: SupportedVoiceLanguage;
  }> {
    this.interruptSpeaking();
    const sttResult = await this.stt.transcribe(audioOrText, languageHint || this.activeLanguage);
    const route = this.router.route({
      utterance: sttResult.text,
      contextLanguage: sttResult.detectedLanguage,
    });
    this.activeLanguage = route.detectedLanguage;
    this.history.push({ role: 'user', text: sttResult.text, language: this.activeLanguage });
    return {
      transcript: sttResult.text,
      route,
      activeLanguage: this.activeLanguage,
    };
  }

  public async speakResponse(text: string, language?: SupportedVoiceLanguage) {
    const lang = language || this.activeLanguage;
    this.speaking = true;
    this.bargeInTriggered = false;
    const result = await this.tts.synthesize(text, lang);
    this.speaking = false;
    this.history.push({ role: 'assistant', text, language: lang });
    return result;
  }
}
