# AEGIS VOICE-02.1 — Provider & Audio Architecture

### 1. Audio & Codec Boundary (`src/core/audioCodecAdapter.ts`)
- Enforces typed `AudioFrame` contracts (`pcm_s16le`, `mulaw`, `alaw`; `8000`, `16000`, `48000` Hz; max `65536` bytes/frame).
- Rejects odd-byte `pcm_s16le` frames, empty payloads, and unsupported sample rates.

### 2. Sarvam AI Adapter Seam (`src/core/voiceSessionManager.ts`)
- `SarvamSpeechAdapter` implements `SpeechToTextProvider` (`saaras:v4`) and `TextToSpeechProvider` (`bulbul:v4-flash`).
- Fails closed with `BLOCKED_CONFIGURATION` unless `VOICE_LIVE_PROVIDER_TESTS=true` and `SARVAM_API_KEY` are explicitly provided.
