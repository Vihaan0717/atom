# AEGIS VOICE-03.3 — Implementation Plan
1. Connect `DevVoiceHarness` (simulated STT/TTS) $\to$ `AgentRuntimeCoordinator` $\to$ `ModelRouter` $\to$ `qwen3:1.7b` $\to$ `places.search_nearby` tool.
2. Verify honest classification: `LOCAL QWEN + AUDIO PLAYBACK PASS`, `REAL SPEECH RECOGNITION BLOCKED`.
