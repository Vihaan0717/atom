# AEGIS 3.0 — Phase 7 Production Deployment Checklist

- [x] Cloudflare account authenticated (`npx wrangler login`)
- [x] D1 database created (`aegis-db`, `a69b6e5c-4339-427b-8212-e977876a8e63`) and bound in `wrangler.toml`
- [x] Local & remote D1 migrations applied (`0001`–`0004`)
- [x] `GEMINI_API_KEY` uploaded via `npx wrangler secret put GEMINI_API_KEY`
- [x] `npm run build` (`tsc --noEmit && vite build`) passes
- [x] `npm test` (`vitest run`) passes (13/13 tests)
- [ ] Set `GEMINI_MODEL = "gemini-2.0-flash"` and `AUTH_MODE = "production"` (with Cloudflare Access JWT) before public deployment
- [ ] User authorization to run `npx wrangler deploy`
