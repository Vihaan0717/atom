# AEGIS VOICE-02.2 — Security & Privacy Review

1. **No Always-Listening**: `BrowserMicController` only requests `getUserMedia` on explicit `startCapture()`.
2. **No Raw Audio Persistence**: Audio frames are processed in-memory and never written to disk or D1.
3. **Server-Side Secrets**: `SARVAM_API_KEY` is never bundled into `src/client/`.
4. **Fail-Closed Cost Guard**: `SarvamSpeechAdapter` throws `BLOCKED_CONFIGURATION` unless `VOICE_LIVE_PROVIDER_TESTS=true` and `SARVAM_API_KEY` are set.
