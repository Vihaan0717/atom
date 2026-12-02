/**
 * AEGIS VOICE-03.2 — Development-Only Local Voice Provider Harness
 * Explicitly blocked in production (NODE_ENV === 'production').
 * Never labelled as real Sarvam STT/TTS.
 */
import type { SpeechToTextProvider, TextToSpeechProvider } from './voiceSessionManager';
import type { SupportedVoiceLanguage } from './voiceIntentRouter';

export class DevVoiceHarness implements SpeechToTextProvider, TextToSpeechProvider {
  readonly providerId = 'mock_dev_harness_only';

  constructor(nodeEnv: string = typeof process !== 'undefined' ? process.env.NODE_ENV ?? 'test' : 'test') {
    if (nodeEnv === 'production') {
      throw new Error('SECURITY_BLOCK: DevVoiceHarness cannot be instantiated in production.');
    }
  }

  async transcribe(_audioChunk: Uint8Array | string, languageHint: SupportedVoiceLanguage = 'en-IN') {
    const samples: Record<SupportedVoiceLanguage, string> = {
      'te-IN': 'నా దగ్గర మంచి బిర్యానీ రెస్టారెంట్ ఎక్కడ ఉంది?',
      'hi-IN': 'आसपास कोई मेडिकल स्टोर या अस्पताल है क्या?',
      'en-IN': 'Find pizza places near me in Madhapur 500081',
    };
    return {
      text: samples[languageHint],
      detectedLanguage: languageHint,
      confidence: 1.0,
    };
  }

  async synthesize(text: string, _language: SupportedVoiceLanguage) {
    return {
      audioBytes: Math.max(880, text.length * 160),
      durationMs: Math.max(250, text.length * 40),
      cancelled: false,
    };
  }
}
