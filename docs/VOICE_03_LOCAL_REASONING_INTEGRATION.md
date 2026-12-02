# AEGIS VOICE-03 — Local Reasoning Integration
- Pipeline: `Speech transcript -> VoiceSessionManager -> VoiceIntentRouter -> AgentRuntimeCoordinator -> ModelRouter -> OllamaLocalModelAdapter (qwen3:1.7b)`.
- Verified in `VOICE-02.6` (`5,984 ms`, `80` tokens) with zero cloud fallback.
