# AEGIS 3.0 — Agent Health

All **10** permanent agents (`01` JARVIS through `10` AEGIS Growth) are registered in `src/core/agentRegistry.ts` and have distinct versioned profiles in `src/core/agentIdentityRegistry.ts`.
- **UI Discrepancy**: `src/App.tsx` header text says `"9 Core Agents"` instead of `"10 Core Agents"`.
- **Dynamic Specialist Workers**: 29 templates registered in `src/core/workerRoleRegistry.ts` with bounded concurrency (`max = 2`).
