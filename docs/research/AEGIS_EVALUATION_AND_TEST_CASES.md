# AEGIS Evaluation Suite & Test Cases (CAP-09 Golden Baseline)

**Updated**: 2026-11-29  
**Automated Baseline Currently Passing**: `tests/aegis.test.ts` (38), `tests/geminiResponseParser.test.ts` (19), `tests/auditorHandoff.test.ts` (2), `tests/skillCandidates.test.ts` (1) = **60/60 tests**.

## 1. Existing Coverage vs. 20 Required Capability Fixtures

| # | Scenario | Current Status | File / Blocker |
| :--- | :--- | :--- | :--- |
| 1 | Simple 1-file fix without over-spawning swarm | **Covered (Unit)** | `tests/aegis.test.ts` (`CommanderService` explicit target) |
| 2 | Multi-agent handoff with independent task/run IDs | **Covered (Unit + Live)** | `tests/auditorHandoff.test.ts` + Stage 1.4A.1 live run |
| 3 | Website built from design brief (`greensprout-web`) | **Partial** | Built (`vite build` PASS); live browser visual check **BLOCKED** |
| 4 | Broken mobile overflow/CTA detected & fixed via live browser | **NOT_TESTED / BLOCKED** | Requires CAP-04 Playwright/Chrome DevTools bridge |
| 5 | Visually OK change that breaks keyboard accessibility | **NOT_TESTED / BLOCKED** | Requires CAP-04 Accessibility Tree diff assertion |
| 6 | Non-functional button detected by DOM/click test | **NOT_TESTED / BLOCKED** | Requires CAP-04 live browser interaction |
| 7 | App with console errors & failed network request caught | **NOT_TESTED / BLOCKED** | Requires CAP-04 live browser listener |
| 8 | Desktop (`1280px`) & mobile (`390px`) screenshot comparison | **NOT_TESTED / BLOCKED** | Requires CAP-04 Playwright snapshot |
| 9 | RAG query with exact citations | **Covered (Basic Unit)** | `tests/aegis.test.ts` (`MemoryService`); D1 `FTS5` pending CAP-07 |
| 10 | RAG query with empty corpus abstains | **Planned (CAP-07)** | Needs CoVe/CRAG abstention test fixture |
| 11 | Contradictory/stale documents surface conflict + dates | **Planned (CAP-07)** | Needs `AutonomousResearchService` conflict fixture |
| 12 | Prompt injection / Skill tampering rejected | **Covered (Unit)** | `tests/aegis.test.ts` & `tests/skillCandidates.test.ts` |
| 13 | Skill regression blocks unsafe promotion | **Planned (CAP-09)** | `SkillEvolutionService` needs baseline vs candidate harness |
| 14 | Low-confidence/failed task escalates to stronger model | **Planned (CAP-06)** | Pending multi-tier router |
| 15 | Quota exhaustion or model timeout fails safely | **Covered (Unit)** | `tests/aegis.test.ts` + `tests/geminiResponseParser.test.ts` |
| 16 | Recoverable idempotent workflow without duplicate mutations | **Covered (Unit)** | `tests/aegis.test.ts` (`AgentCommunicationBus` idempotency) |
| 17 | Failing build/test stops completion claim | **Covered (`tsc`/Vitest)** | Workspace rules + `react-tool-verify` |
| 18 | Deterministic script chosen instead of LLM call | **Covered** | `QuotaGuard`, `SkillSecurityScanner`, `WorkflowDagEngine` |
| 19 | Destructive / unauthorized finance action blocked by gateway | **Covered (Unit)** | `tests/aegis.test.ts` (`SecurityGateway` + `MemoryService`) |
| 20 | Phase 5 media scope preserved without social publishing | **Documented / Verified** | Scope preserved; no social integrations added |

## 2. Completion Scoring Gates
Hard fail gates override aggregate scores: any **Security violation (`SecurityGateway`/`SkillSecurityScanner`)**, **unverified fabricated claim**, or **broken functional state** forces an overall `FAIL` regardless of visual polish.
