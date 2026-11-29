# PROJECT AEGIS 3.0 — Foundation

Cloud-first, nine-agent personal AI operating-system foundation. This starter implements the initial architecture boundary, registries, policy checks, task persistence API and dashboard shell. It is **not** a deployed or production-complete autonomous system.

## Fixed runtime roles

1. JARVIS — personal executive interface
2. COMMANDER — task planning and delegation
3. RESEARCH — research and evidence
4. DEVELOPER — software engineering
5. ANALYST — calendar and financial analysis
6. AUDITOR — verification and common sense
7. AUTOMATION — schedules and operations
8. MEMORY — RAG and workflow learning
9. DOCUMENT — documents, creative media and vision tools

## Requirements

- Node.js 20+
- npm 10+
- Cloudflare account for remote deployment (optional for local development)

No local model, Docker, GPU workload or paid API is required for this foundation. The mock provider is the default.

## Quick start

```bash
npm install
npm run dev:api
```

Before using task endpoints, apply the initial local D1 migration from the repository root:

```bash
npm run db:migrate:local --workspace @aegis/api
```

In a second terminal:

```bash
npm run dev:dashboard
```

The API runs on `http://localhost:8787`; the dashboard runs on `http://localhost:5173` and proxies `/api` to the Worker.

For local development, the API supports `AUTH_MODE=development` and only accepts requests carrying `x-aegis-dev-user: local-owner`. This mode is for localhost only. Do not deploy with development auth enabled.

## Tests and checks

```bash
npm test
npm run typecheck
npm run build
```

## Cloudflare setup

1. Create a D1 database and update `database_id` in `apps/api/wrangler.toml`.
2. Apply migrations with `npx wrangler d1 migrations apply aegis-db --local` for local D1 or `--remote` after reviewing the target account/database.
3. Configure production authentication at the Cloudflare edge (Cloudflare Access) and implement/verify JWT audience validation before public deployment. The production auth adapter intentionally fails closed until configured.
4. Configure Worker secrets using `wrangler secret put`; never place secrets in `wrangler.toml` or Vite variables.
5. Deploy only after the security checklist in `docs/SECURITY_MODEL.md` is complete.

## Current implementation boundary

- Implemented: fixed nine-agent registry, skill/tool registries, permission checks, Commander task planning, mock model adapter, D1 schema, authenticated API boundary for local development, task persistence routes, health endpoint, dashboard shell, tests and project documentation.
- Not implemented yet: real Gemini inference, production Cloudflare Access JWT verification, live voice, calendar OAuth, bank integrations, media rendering, social publishing, person detection, RAG embeddings, reinforcement learning and scheduled production workflows. These belong to later milestones and require provider-specific verification.

See `docs/IMPLEMENTATION_ROADMAP.md` before expanding scope.
