# AEGIS 3.0 — Feature & Page Inventory

| Feature / UI View | Source | Status | Mode |
|---|---|---|---|
| JARVIS Command Center | `src/App.tsx`, `src/core/swarmOrchestrator.ts` | `PARTIAL` | `REAL_FRONTEND`, `MOCK_ADAPTER`, `LOCAL_PERSISTENCE` (in-memory) |
| Live Swarm & Agent Registry | `src/App.tsx`, `src/core/agentRegistry.ts` | `PARTIAL` | `REAL_FRONTEND` (UI header says "9 Core Agents" while `CORE_AGENTS` has 10) |
| Workflow Studio | `src/App.tsx`, `src/core/workflowDagEngine.ts` | `PARTIAL` | Backend DAG engine `PASS`; UI is read-only summary |
| Task Control | `src/App.tsx`, `src/core/repositories.ts` | `PASS` | `REAL_FRONTEND`, `LOCAL_PERSISTENCE` |
| Communications | `src/App.tsx`, `src/core/agentBus.ts` | `PASS` | `REAL_FRONTEND`, `LOCAL_PERSISTENCE` |
| Engineering & CI/CD | `src/App.tsx`, `src/core/cicdService.ts` | `PARTIAL` | `MOCK_ADAPTER` (labelled `MOCK`) |
| Browser & DOM Lab | `src/App.tsx`, `src/core/browserAutomation.ts` | `PARTIAL` | `MOCK_ADAPTER` (labelled `MOCK`, SSRF/allowlist enforced) |
| Personal Intelligence | `src/App.tsx`, `calendarService.ts`, `financeService.ts` | `PARTIAL` | Backend `PASS` in Vitest; UI shows summary counts only |
| Security Center | `src/App.tsx`, `src/core/securityGateway.ts` | `PASS` | `REAL_FRONTEND`, `REAL_BACKEND` |
| Growth / Research / Skill Evolution / Scheduler | `src/core/*.ts`, `src/worker/index.ts` | `PARTIAL` | Backend & APIs `PASS` in Vitest (36/36); not yet wired into `src/App.tsx` tabs |
