# AEGIS VOICE-02.2 — Implementation Plan

1. **Audio Conversion (`src/core/audioCodecAdapter.ts`)**: `AudioConverter.float32ToPcm16Le` & `downsamplePcm16Le` (48 kHz $\to$ 16 kHz / 8 kHz).
2. **Browser Push-to-Talk (`src/client/voiceMicController.ts`)**: `BrowserMicController` with explicit `startCapture()`, `stopCapture()`, `cancelCapture()`, `sessionSeq` stale-session guard, and `stopPlayback()` barge-in.
3. **Sarvam Adapter (`src/core/voiceSessionManager.ts`)**: `SarvamSpeechAdapter` (`saaras:v4` / `bulbul:v4-flash`) gated behind `VOICE_LIVE_PROVIDER_TESTS=true` + `SARVAM_API_KEY`.
