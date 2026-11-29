# AEGIS 3.0 — P0.4: Gemini Multipart Response Parsing & Completion Diagnostics

## Root Cause
`GeminiModelAdapter.generate()` in `src/core/aiAdapter.ts` previously extracted text using:
`data.candidates?.[0]?.content?.parts?.[0]?.text`
This failed with `Malformed Gemini API response: missing candidate text.` whenever Gemini returned multipart responses, `thought: true` parts before the answer, `functionCall` parts, or non-STOP completion reasons (`MAX_TOKENS`, `SAFETY`, `RECITATION`, `promptFeedback.blockReason`).

## Changes Implemented
1. **Types (`src/core/types.ts`)**:
   - Added `GeminiCompletionStatus`, `GeminiFunctionCall`, and `GeminiUsageMetadata`.
   - Extended `AIResponse` with optional `model`, `responseId`, `modelVersion`, `finishReason`, `completionStatus`, `usageMetadata`, `functionCalls`, and `correlationId` while preserving backward compatibility.
2. **Multipart & Diagnostics Parser (`src/core/aiAdapter.ts`)**:
   - Added exported `parseGeminiResponse(data, model)` that iterates all `candidates[0].content.parts`, concatenates user-facing `text` parts in order, excludes `thought: true` parts, ignores non-text media parts, and extracts `functionCall` parts with `thoughtSignature`.
   - Classifies `promptFeedback.blockReason` (`PROMPT_BLOCKED`), `SAFETY`, `RECITATION`, `BLOCKLIST`, `PROHIBITED_CONTENT`, `UNEXPECTED_TOOL_CALL`, `MALFORMED_FUNCTION_CALL`, `MAX_TOKENS` (distinguishing `PARTIAL_MAX_TOKENS` from empty `MAX_TOKENS`), `EMPTY_USER_VISIBLE_TEXT`, and `UNKNOWN_COMPLETION`.
   - Updated `GeminiModelAdapter.generate()` to return `MODEL_TOOL_CALL_UNSUPPORTED` (`ProviderError`, HTTP 422) when a model returns `functionCall`-only output without enabled tool execution.
