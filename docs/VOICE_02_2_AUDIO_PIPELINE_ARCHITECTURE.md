# AEGIS VOICE-02.2 — Audio Pipeline Architecture

```
Browser Mic (48kHz Float32) -> BrowserMicController (Push-to-Talk)
  -> AudioConverter.float32ToPcm16Le -> AudioConverter.downsamplePcm16Le (16kHz)
  -> AudioCodecValidator.validateFrame -> SarvamSpeechAdapter / MockSpeechProvider
  -> VoiceSessionManager -> VoiceIntentRouter -> ModelRouter (qwen3:1.7b)
  -> TTS -> BrowserMicController.registerPlayback() (Barge-in stops active handle)
```
