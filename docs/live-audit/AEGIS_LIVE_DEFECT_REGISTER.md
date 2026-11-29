# AEGIS 3.0 — Live Audit Defect Register

| ID | Layer | Severity | Status | Description |
| :--- | :--- | :--- | :--- | :--- |
| **DEF-01** | Environment | **P1** | `BLOCKED_ENVIRONMENT` | Host Chrome `DevToolsActivePort` unavailable and `playwright` not installed in `package.json`, blocking live Chromium UI/screenshot verification. |
| **DEF-02** | External Provider | **P2** | `BLOCKED_EXTERNAL` | Upstream Gemini Developer API free-tier returned HTTP 429 / 15s timeout during earlier live checks (AEGIS `PROVIDER_TIMEOUT` 504 + D1 cleanup verified). |
| **DEF-03** | Governance | **P3** | `OPEN` | `AGENTS.md` specifies 9 logical agents while `src/core/agentRegistry.ts` includes `10 business_development`. |
