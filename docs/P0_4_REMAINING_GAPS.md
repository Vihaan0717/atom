# AEGIS 3.0 — P0.4 Remaining Gaps

1. **Tool Execution Loop**: `GeminiModelAdapter.generate()` currently detects `functionCall` parts and returns `MODEL_TOOL_CALL_UNSUPPORTED` when no tool-execution loop is enabled. Wiring authorized `functionCall` continuation through `SecurityGateway` and `SwarmOrchestrator` remains future work if model-driven tool calling is enabled.
2. **Stage 1.4 Full 10-Agent Mission**: Not yet re-run; P0.4 focused on fixing and verifying the Gemini multipart response parser and completion diagnostics.
