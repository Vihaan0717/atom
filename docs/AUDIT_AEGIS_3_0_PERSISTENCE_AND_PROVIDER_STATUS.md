# AEGIS 3.0 — Persistence & Provider Status

| Component | Active Mode in Local/Test | Remote / Live Status |
|---|---|---|
| **Model Provider** | `MockModelAdapter` (₹0) | `GeminiModelAdapter` (`gemini-3.6-flash` + `GEMINI_API_KEY` secret) awaits `npx wrangler deploy` |
| **Database** | `InMemory*Repository` (Vitest) | `aegis-db` (`a69b6e5c-4339-427b-8212-e977876a8e63`) has `0001`–`0004` applied remotely; `0005` local only |
| **Research** | `arXiv` & `Crossref` `LIVE_AND_VERIFIED` | `OpenAlex` `RATE_LIMITED` (HTTP 429 anonymous) |
| **GitHub / CI/CD / Browser** | `MOCK_ONLY` | Clearly labelled `MOCK` |
| **Google Calendar** | `CalendarService` (Vitest) | `BLOCKED` (OAuth client required) |
