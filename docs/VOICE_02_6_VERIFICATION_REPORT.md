# AEGIS VOICE-02.6 — Verification Report

| Capability | Status | Evidence |
| :--- | :---: | :--- |
| **Microphone capture (`getUserMedia` + `AudioWorklet`)** | **PASS** | `97` frames, `12,416` samples, `1,211` non-zero, `endedAfterStop: true` |
| **PCM16LE conversion & FIR anti-alias** | **PASS** | `tests/voice02_3AudioAndUi.test.ts` |
| **Local Qwen3 1.7B reasoning (text-supplied)** | **PASS** | `5,984 ms`, `80` tokens |
| **Browser playback & interruption** | **PASS** | `tests/voice02_2Pipeline.test.ts`, `tests/voice02_4Conversation.test.ts` |
| **Live Sarvam STT/TTS** | **BLOCKED** | `BLOCKED_OWNER_CONFIGURATION` (`SARVAM_API_KEY` not configured) |
| **Deterministic Suite & Build** | **PASS** | **23/23 files, 177/177 tests**, `tsc --noEmit` & `vite build` exited `0` |
