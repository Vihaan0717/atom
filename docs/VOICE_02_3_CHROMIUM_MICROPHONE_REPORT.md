# AEGIS VOICE-02.3 — Chromium Microphone Report
- **Fixture**: 1s 48 kHz 16-bit mono WAV (`440 Hz` sine) served on `127.0.0.1` secure origin.
- **Result**: `{"trackCount":1,"maxAmp":0,"endedAfterStop":true}` (`getUserMedia` succeeded, 1 audio track captured, `track.stop()` ended track cleanly).
- **Limitation**: Headless Chromium `AnalyserNode` without an audio output sink reported `maxAmp: 0`.
