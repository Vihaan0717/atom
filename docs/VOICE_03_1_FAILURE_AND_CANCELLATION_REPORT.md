# AEGIS VOICE-03.1 — Failure & Cancellation Report
- Verified HTTP `401` (`AUTH_FAILED`), `402` (`INSUFFICIENT_CREDITS`), `429` (`RATE_LIMITED`), `400` (`INVALID_AUDIO_FORMAT`), duplicate `turnId` suppression, and `AbortSignal` cancellation (`tests/voice03_1LocalE2E.test.ts`, `tests/voice03SarvamPipeline.test.ts`).
