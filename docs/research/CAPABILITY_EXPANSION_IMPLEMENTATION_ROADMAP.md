# AEGIS Capability Expansion Implementation Roadmap (CAP-00 – CAP-10)

**Continuity Policy**: Existing Phases `0–9.5` remain untouched. This roadmap defines incremental `CAP-*` slices prioritized by highest user value, lowest risk, and strict `₹0` free-tier compliance.

## 1. Completed Reconnaissance & Foundation Checkpoints
- **CAP-00 (Baseline Audit)**: **DONE** — Full repository, D1 schema, API route, `.git`, and browser blocker audit (`AEGIS_CURRENT_STATE_AUDIT.md`).
- **CAP-01 (Research Foundation)**: **DONE** — Competitor comparison, curated source/paper ledger (`AI_RESEARCH_PAPER_LEDGER.md`), and 5 governed `CLEAN_FOR_REVIEW` candidate `SKILL.md` skills packaged with SHA-256 hashes.

## 2. Recommended Next 1–3 Implementation Increments (Immediate Priority)

### Increment 1: CAP-02 — D1 Skill Persistence, Async Hash Approval & Progressive Injection
- **Status**: **DONE (Verified 2026-11-29)** — Implemented in `migrations/0006_cap02_skills_quota.sql`, `src/core/cap02Repositories.ts`, `src/core/jarvisSkillRouter.ts`, `src/core/aiAdapter.ts`, `src/core/swarmOrchestrator.ts`, and `src/worker/index.ts`. Verified via `npx wrangler d1 migrations apply aegis-db --local` and 64/64 tests (`tests/cap02.test.ts`).

### Increment 2: CAP-04 — Live BrowserObservationAdapter & Multimodal VLM Critique
- **Rationale / Value**: Unlocks true visual + DOM verification (`render -> observe DOM + PNG -> VLM critique -> patch -> retest`).
- **Impacted Modules**: `src/core/browserAutomation.ts` (add `PlaywrightObservationAdapter` alongside `MockBrowserAutomationAdapter`), `src/core/aiAdapter.ts` (support optional `inlineData` images for `04`/`06`).
- **Blocker / Dependency**: User enables Chrome `chrome://inspect/#remote-debugging` or installs Playwright dev package locally; falls back cleanly to `MockBrowserAutomationAdapter` + honest `BLOCKED` status otherwise.

### Increment 3: CAP-03 + CAP-06 — Bounded ReAct Tool Loop & D1-Backed `QuotaGuard`
- **Rationale / Value**: Enables `SwarmOrchestrator` to handle `functionCall` safely through `ToolRegistry` + `SecurityGateway` (max 4 steps/task) while persisting daily free-tier token budgets in D1 `usage_daily`.
- **Impacted Modules**: `src/core/swarmOrchestrator.ts`, `src/core/aiAdapter.ts`, `src/worker/index.ts`, `src/core/repositories.ts`.

## 3. Later Ordered Tracks
- **CAP-05**: Frontend Design Brief + Automated Contrast/Overflow Quality Gate in CI.
- **CAP-07**: D1 `FTS5` (BM25) + CoVe/CRAG verification inside `MemoryService` and `03 Research`.
- **CAP-08**: Owner-authorized `git init` + CI/WebContainer remote sandbox runner + roster reconciliation (`9` vs `10`).
- **CAP-09 / CAP-10**: Automated 20-case golden evaluation runner (`tests/`) and OpenTelemetry-compatible run traces.
