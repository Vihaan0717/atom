# AEGIS VOICE-02.6 — Implementation Plan
1. Diagnose zero-sample `AudioWorkletNode` capture by connecting `micNode -> GainNode(0) -> AudioContext.destination`.
2. Verify `getUserMedia` fake-mic capture (`frames`, `totalSamples`, `nonZeroCount`, `readyState`, `endedAfterStop`).
3. Confirm deterministic suite, `tsc --noEmit`, `vite build`, and live `qwen3:1.7b` reasoning.
