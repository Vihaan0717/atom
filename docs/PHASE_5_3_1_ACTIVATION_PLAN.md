# AEGIS 3.0 — Phase 5.3.1 Activation Plan

## 1. Cloudflare D1 Activation
1. Authenticate Wrangler: `npx wrangler login`
2. Create D1 database: `npx wrangler d1 create aegis-db`
3. Update `database_id` in `wrangler.toml`.
4. Apply local migrations: `npx wrangler d1 migrations apply aegis-db --local`
5. Apply remote migrations: `npx wrangler d1 migrations apply aegis-db --remote`

## 2. Gemini Free-Tier Activation
1. Store API key as Worker secret: `npx wrangler secret put GEMINI_API_KEY`
2. Set `GEMINI_MODEL = "gemini-2.0-flash"` in `wrangler.toml` `[vars]`.

## 3. SSE & Provider Status
- `GET /api/swarm/events/stream?cursor=N` returns `text/event-stream` with `id:` and `event:` frames.
- `GET /api/providers/status` reports `MOCK` / `LOCAL` / `SSE` / `LIVE` based on actual `env` bindings.
