# AEGIS 3.0 — Integration Matrix

| Integration | Purpose | Free-Tier / Auth Model | Target Phase |
|---|---|---|---|
| **Cloudflare Workers + D1** | Serverless API & SQLite persistence | Cloudflare Free Tier | Phase 1 |
| **Mock Model Adapter** | Deterministic offline/CI inference | ₹0 (Local/Test) | Phase 1 |
| **Google Gemini API** | Primary cloud LLM inference | Free Tier API Key (server-side) | Phase 2 |
| **Cloudflare Workers AI** | Fallback cloud inference | Free Tier daily neurons | Phase 2 |
| **GitHub API / Actions** | Branching, PRs, bounded CI/media | Free Tier OAuth / Token | Phase 3 |
| **Google Calendar** | Events, reminders, briefings | OAuth 2.0 (narrow scope) | Phase 4 |
| **YouTube / Instagram APIs** | Authorised content publishing | Official OAuth 2.0 | Phase 5 |
