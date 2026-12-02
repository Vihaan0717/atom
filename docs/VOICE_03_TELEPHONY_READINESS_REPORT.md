# AEGIS VOICE-03 — Telephony Readiness Report

**Status**: **`BLOCKED_OWNER_CONFIGURATION`**

### Prerequisites Before Live Exotel PSTN Dialing
1. Live in-app voice round-trip (`VOICE_IN_APP_STT_LIVE` + `VOICE_IN_APP_TTS_LIVE`) passing.
2. Exotel account, KYC, permitted ExoPhone caller ID, and server-side secrets configured.
3. Authenticated public `wss://` telephony edge deployed (never exposing local sidecar).
4. Explicit per-call owner approval via `ConsentTokenManager`.
