# AEGIS VOICE-02.3 — Audio Quality Report
- **Filter**: 15-tap Hamming-windowed sinc FIR low-pass filter (`fc = 0.45 * toRate`).
- **Verified**: `NaN`/`Infinity` -> `0`, full-scale clipping `[-32768, 32767]`, 500 Hz sine preserved, 12 kHz above-Nyquist tone attenuated (<25% RMS of 500 Hz), 48 kHz -> 16 kHz & 8 kHz.
- **Limitation**: Fixed 15-tap FIR (not studio-grade polyphase resampling).
