# AEGIS 3.0 — Phase 9.2.1 Remaining Gaps

1. **Remote D1 Persistence**: `CollectiveKnowledgeService` and `MemoryService` are verified with in-memory stores in Vitest; remote D1 persistence for Phase 9.2.1 requires `npx wrangler deploy` and a live Worker smoke test.
2. **Live Gemini Inference**: `GeminiModelAdapter` is implemented with privacy redaction and `QuotaGuard`, but live model-backed multi-agent execution awaits `npx wrangler deploy`.
3. **External Integrations**: GitHub, CI/CD, and Browser Lab remain `MOCK_ONLY`; Google Calendar OAuth remains `BLOCKED_BY_EXTERNAL_CREDENTIALS`.
