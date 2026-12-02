# AEGIS VOICE-02.6 — PCM Pipeline Report
- `AudioConverter.float32ToPcm16Le` + `AudioConverter.downsamplePcm16Le` (15-tap Hamming-windowed sinc FIR, 48 kHz $\to$ 16 kHz / 8 kHz): **PASS (`IMPLEMENTED_AND_TESTED`)** (`tests/voice02_3AudioAndUi.test.ts`, `tests/voice02_4Conversation.test.ts`).
