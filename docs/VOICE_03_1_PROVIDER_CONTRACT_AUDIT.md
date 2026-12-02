# AEGIS VOICE-03.1 — Provider Contract Audit
- **Checked**: 2026-12-02 against `src/core/sarvamSpeechAdapter.ts`.
- **STT (`saaras:v4`)**: HTTP POST `https://api.sarvam.ai/speech-to-text`, header `api-subscription-key`, `language_code` (`te-IN`, `hi-IN`, `en-IN`).
- **TTS (`bulbul:v4-flash`)**: HTTP POST `https://api.sarvam.ai/text-to-speech`, header `api-subscription-key`, `target_language_code`, `speaker`, `inputs`.
