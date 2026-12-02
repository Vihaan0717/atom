# AEGIS VOICE-02.4 — Implementation Plan
1. Investigate Chromium fake-microphone `maxAmp: 0` with `AudioContext.resume()` and muted `GainNode` destination.
2. Connect `VoicePanel.tsx` to `VoiceSessionManager` + `MockSpeechProvider` (transcript, processing, response, playback/cancel).
3. Verify `AudioConverter` $\to$ `VoiceSessionManager` $\to$ `ModelRouter` $\to$ `BrowserMicController` barge-in in `tests/voice02_4Conversation.test.ts`.
