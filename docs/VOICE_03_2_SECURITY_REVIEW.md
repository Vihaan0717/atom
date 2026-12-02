# AEGIS VOICE-03.2 — Security Review
- `DevVoiceHarness` throws `SECURITY_BLOCK` if `NODE_ENV === 'production'`.
- Zero API keys in `src/client/`, zero raw audio persistence, explicit push-to-talk only.
