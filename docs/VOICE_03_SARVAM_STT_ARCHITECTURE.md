# AEGIS VOICE-03 — Sarvam STT Architecture (`saaras:v4`)
- Endpoint: `https://api.sarvam.ai/speech-to-text`, header: `api-subscription-key`, model: `saaras:v4`, languages: `te-IN`, `hi-IN`, `en-IN`.
- Duplicate turn suppression via `seenTurnIds` and `AbortSignal` cancellation.
