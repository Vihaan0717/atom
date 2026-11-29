# AEGIS 3.0 — Cloudflare Deployment Guide (₹0 Free Tier)

## 1. Create Free Cloudflare D1 Database
```bash
npx wrangler d1 create aegis-db
```
Copy the returned `database_id` into `wrangler.toml` under `[[d1_databases]]`.

## 2. Apply Migrations
Local:
```bash
npx wrangler d1 migrations apply aegis-db --local
```
Remote (after reviewing target account):
```bash
npx wrangler d1 migrations apply aegis-db --remote
```

## 3. Configure Server-Side Secrets (Never in `wrangler.toml` or Vite)
```bash
npx wrangler secret put GEMINI_API_KEY
```
Set `GEMINI_MODEL` in `wrangler.toml` `[vars]` (e.g. `gemini-2.0-flash`).

## 4. Build & Deploy
```bash
npm run build
npx wrangler deploy
```
Note: Set `AUTH_MODE = "production"` and configure Cloudflare Access JWT verification before public deployment.
