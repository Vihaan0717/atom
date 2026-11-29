# CHANGELOG

## [0.8.1] - 2026-11-28 (Phase 8.1)
### Added
- `GrowthResearchService` (`src/core/growthResearchService.ts`) with Niche Discovery (default `Hyderabad, Telangana, India`), Source Registry (`USER_PROVIDED` / `TEST`), Contact Verification states, and `OBSERVED_FACT` vs `REASONABLE_HYPOTHESIS` separation.
- Worker endpoints `GET /api/growth/sources` and `POST /api/growth/niche-research`.
- `docs/PHASE_8_1_GAP_ANALYSIS.md` and `docs/PHASE_8_1_VERIFICATION_REPORT.md`.

## [0.7.0] - 2026-11-28 (Phase 7)
### Verified
- Added `docs/PHASE_7_SECURITY_AUDIT.md`, `docs/PHASE_7_DEPLOYMENT_CHECKLIST.md`, and `docs/PHASE_7_VERIFICATION_REPORT.md`.
- Verified full build (`npm run build`) and all 13 automated tests (`npm test`).

## [0.6.0] - 2026-11-28 (Phase 6)
### Added
- `MemoryService` (`src/core/memoryService.ts`) for domain-scoped RAG retrieval, feedback recording, and safe improvement proposals (blocking security/policy mutations).
- Worker endpoints `/api/memory/query`, `/api/memory/documents`, and `/api/memory/proposals`.
- Phase 6 unit tests in `tests/aegis.test.ts`.

## [0.5.3] - 2026-11-28 (Phase 5.3)
### Added
- `docs/PHASE_5_3_INFRASTRUCTURE_AUDIT.md`, `docs/DEPLOYMENT_GUIDE.md`, and `docs/PHASE_5_3_VERIFICATION_REPORT.md`.
- Authenticated SSE event stream `GET /api/swarm/events/stream?cursor=N` and `GET /api/providers/status` in `src/worker/index.ts`.
- Phase 5.3 tests for provider status reporting and SSE stream authentication.

## [0.5.2] - 2026-11-28 (Phase 5.2)
### Verified
- Added `docs/PHASE_5_2_VERIFICATION_REPORT.md` classifying all capabilities (`IMPLEMENTED_AND_TESTED`, `MOCK_ONLY`, `BLOCKED_BY_EXTERNAL_CREDENTIALS`).
- Added Phase 5.2 E2E test proving full `USER -> JARVIS -> Commander -> Specialists -> Auditor -> JARVIS` execution over Worker APIs.

## [0.5.0] - 2026-11-28 (Phase 5)
### Added
- Incremental D1 migration `migrations/0004_phase5_swarm.sql` (`swarm_events`, `worker_instances`, `workflow_definitions`, `ci_pipeline_runs`, `browser_sessions`).
- `WorkerRuntimeService` and `WORKER_ROLE_TEMPLATES` (`src/core/workerRoleRegistry.ts`) with bounded concurrency (max 2 running AI workers).
- `SwarmEventBus` (`src/core/swarmEventBus.ts`) with cursor-based event replay.
- `WorkflowDagEngine` (`src/core/workflowDagEngine.ts`) with cycle detection and pause/resume/cancel controls.
- `CicdService` (`src/core/cicdService.ts`) and `MockBrowserAutomationAdapter` (`src/core/browserAutomation.ts`) with domain allowlist enforcement.
- Worker APIs `/api/swarm/status`, `/api/swarm/workers`, `/api/swarm/events`, `/api/workers/spawn`, `/api/workflows`, `/api/ci/runs`, `/api/browser/sessions`.

## [0.4.0] - 2026-11-28 (Phase 4)
### Added
- Incremental D1 migration `migrations/0003_phase4_personal.sql` for Calendar, Reminders, and isolated Finance tables.
- `CalendarService` (`src/core/calendarService.ts`) with OAuth CSRF state validation, AES-GCM token encryption, HTTP 410 sync-token recovery, and conflict detection.
- `ReminderService` (`src/core/reminderService.ts`) with natural-language parsing, recurrence, snooze/cancel, and idempotent due-time evaluation.
- `FinanceService` (`src/core/financeService.ts`) with integer `paise` accounting, CSV import/validation, duplicate fingerprinting, and Analyst-only raw data isolation.
- `BriefingService` (`src/core/briefingService.ts`) and Worker API routes `/api/calendar/events`, `/api/reminders`, `/api/finance/summary`, `/api/finance/transactions`, `/api/briefings`.

## [0.3.0] - 2026-11-28 (Phase 3)
### Added
- `DeveloperService` and `MockGitHubAdapter` in `src/core/developerService.ts` with protected-branch (`main`/`master`/`production`) enforcement.
- `AutomationService` in `src/core/automationService.ts` with idempotent Cron job execution and operational summaries.
- Worker endpoints `/api/developer/repos`, `/api/developer/pr`, `/api/automation/jobs`, `/api/automation/summary`, and Cloudflare `scheduled()` Cron Trigger handler.
- Phase 3 acceptance tests in `tests/aegis.test.ts`.

## [0.2.0] - 2026-11-28 (Phase 2)
### Added
- Incremental D1 migration `migrations/0002_phase2_core.sql` (`agent_runs`, `agent_messages`, `decisions`, workflow retry/failure fields).
- Parameterised `D1*Repository` implementations and `InMemory*Repository` test adapters in `src/core/repositories.ts`.
- `AgentCommunicationBus` with sender/receiver validation, sensitive-key blocking, and idempotency.
- `GeminiModelAdapter` (optional, server-side `fetch`, `QuotaGuard`, HTTP 429 handling, and `redactSensitiveContent`).
- `SwarmOrchestrator` executing `USER -> JARVIS -> COMMANDER -> Specialists -> AUDITOR -> JARVIS`.
- Worker endpoints `/api/tasks/:id`, `/api/tasks/:id/messages`, `/api/tasks/:id/runs`, `/api/tasks/:id/cancel`, `/api/tasks/:id/retry`.
- Dashboard views for agent-to-agent messages, agent run history, and task retry controls.

## [0.1.0] - 2026-11-28 (Phase 0 + Phase 1)
### Added
- Phase 0 architecture, security, cost/quota, data model, integration matrix, and acceptance test documentation.
- Phase 1 9-agent registry, skill/tool registries, Security Gateway, `MockModelAdapter`, localhost-only dev auth, and React dashboard.
