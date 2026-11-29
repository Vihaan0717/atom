# AEGIS 3.0 — Phase 9.5 Remaining Gaps

- **Production Cron Trigger**: Local idempotent scheduling is verified in Vitest; live Cloudflare Cron Trigger execution requires `npx wrangler deploy`.
- **Remote D1 & Live Gemini**: Verified in-memory/mock in Vitest; live remote persistence and inference await `npx wrangler deploy`.
