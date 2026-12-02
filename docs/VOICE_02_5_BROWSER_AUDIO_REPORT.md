# AEGIS VOICE-02.5 — Browser Audio Report
- **Test**: `AudioWorkletNode` in headed Chromium (`headless: false`) with `--use-fake-device-for-media-stream`, `--use-fake-ui-for-media-stream`, `--use-file-for-fake-audio-capture=fake_mic_48k.wav`.
- **Result**: `{"trackCount":1,"totalSamples":0,"nonZeroCount":0,"maxAmp":0,"rms":0,"estFreqHz":0,"endedAfterStop":true}`.
- **Status**: Track acquisition & cleanup **`BROWSER_VERIFIED`**; non-zero fake-mic sample capture on this Windows host remains **`BLOCKED_EXTERNAL_DEPENDENCY`** (no active OS audio driver clocking `AudioContext` for `--use-file-for-fake-audio-capture`).
