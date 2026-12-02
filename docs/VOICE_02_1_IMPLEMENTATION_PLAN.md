# AEGIS VOICE-02.1 — Implementation Plan & Stage 0 Audit

**Date**: 2026-12-02  
**Git Base**: `941f9a3` (`master`)  
**Status**: `BLOCKED_OWNER_CONFIGURATION` for live Sarvam STT/TTS & Exotel PSTN; deterministic contracts `IMPLEMENTED_AND_TESTED`.

---

### 1. Stage 0 Capability Audit

| Capability | Current Status | Notes |
| :--- | :---: | :--- |
| VOICE-01 Intent Router (`te-IN`, `hi-IN`, `en-IN`) | **IMPLEMENTED_AND_TESTED** | `src/core/voiceIntentRouter.ts` |
| Places Discovery (`PlacesDiscoveryService`) | **MOCK_ONLY** | `MockPlacesProvider` active; Google Places key not configured |
| `VoiceSessionManager` & Barge-In | **IMPLEMENTED_AND_TESTED** | `src/core/voiceSessionManager.ts` |
| `AudioCodecValidator` (`pcm_s16le`, `mulaw`, `alaw`) | **IMPLEMENTED_AND_TESTED** | `src/core/audioCodecAdapter.ts` |
| `SarvamSpeechAdapter` (`saaras:v4`, `bulbul:v4-flash`) | **BLOCKED_OWNER_CONFIGURATION** | Gated behind `VOICE_LIVE_PROVIDER_TESTS=true` + `SARVAM_API_KEY` |
| `ConsentTokenManager` (single-use, bound) | **IMPLEMENTED_AND_TESTED** | `src/core/telephonyProvider.ts` |
| Exotel PSTN Calling | **BLOCKED_OWNER_CONFIGURATION** | Requires Exotel SID/API key, ExoPhone, and public `wss://` ingress |
