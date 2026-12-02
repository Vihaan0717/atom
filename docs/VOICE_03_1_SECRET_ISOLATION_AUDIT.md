# AEGIS VOICE-03.1 — Secret Isolation Audit
- `SARVAM_API_KEY` is server-only (`src/core/sarvamSpeechAdapter.ts`), never imported in `src/client/`, never logged, and fails closed when missing or disabled.
