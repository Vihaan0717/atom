# AEGIS 3.0 — P0 API Integration Architecture

- **Central API Client**: `src/services/apiClient.ts` (`ApiClient`) handles `GET`/`POST`/`DELETE`, `x-aegis-correlation-id`, `x-aegis-dev-user: local-owner` in dev, `AbortController` timeouts, and structured `ApiError`.
- **Vite Proxy**: `vite.config.ts` proxies `/api/*` to `http://localhost:8787` (Wrangler local Worker).
- **Removed Browser-Side Orchestration**: `src/App.tsx` no longer instantiates `SwarmOrchestrator` or `InMemory*Repository`; all state is fetched from `/api/*`.
- **Canonical Agent Count**: `App.tsx` renders `{agents.length} Core Agents` (10) from `/api/agents`.
