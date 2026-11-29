# AEGIS 3.0 — Broken, Partial & Misleading Features

1. **UI Agent Count Label (`src/App.tsx`)**: Displays `"9 Core Agents"` even though `CORE_AGENTS` now has **10** permanent agents (Agent 10 `AEGIS Growth` added in Phase 8.0).
2. **Frontend-to-Worker Wiring (`src/App.tsx`)**: `App.tsx` runs `SwarmOrchestrator` in-browser with `InMemory*Repository` instead of fetching `/api/*` from the Cloudflare Worker.
3. **Missing UI Tabs**: Growth CRM, Research Lab, Skill Center, and Long-Term Learning have tested backend APIs/services in `src/core/` & `src/worker/index.ts`, but do not yet have dedicated tabs in `src/App.tsx`.
4. **Workflow Studio UI**: Currently a read-only summary in `src/App.tsx` (the `WorkflowDagEngine` backend is `PASS`).
