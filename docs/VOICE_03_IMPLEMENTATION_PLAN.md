# AEGIS VOICE-03 — Implementation Plan
1. Implement `SarvamProductionAdapter` (`src/core/sarvamSpeechAdapter.ts`) for `saaras:v4` STT & `bulbul:v4-flash` TTS.
2. Add `VoiceConversationState` (13 states) to `VoicePanel.tsx`.
3. Verify deterministic contracts & fail-closed gates; mark live Sarvam `BLOCKED_OWNER_CONFIGURATION`.
