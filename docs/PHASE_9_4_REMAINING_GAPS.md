# AEGIS 3.0 — Phase 9.4 Remaining Gaps

- **Sandboxed Executable Runtime**: Intentionally disabled (`SANDBOX_UNAVAILABLE`) inside Cloudflare Workers until a verified isolated runtime is configured.
- **Remote D1 & Live Gemini**: Verified in-memory/mock in Vitest; live remote persistence and inference await user-authorized `npx wrangler deploy`.
