# AEGIS 3.0 — CAP-02 Data-Flow Trace & Implementation Plan

**Date**: 2026-11-29  
**Baseline**: Local Git initialized (`git init`, commit blocked cleanly by missing user identity) + secret-free snapshot at `backups/cap02-baseline-2026-11-29/` (manifest SHA-256 `4BD2451DFFF2AAAC564FA2E0DC34C915B5CC47B5351E9F79193516933FFA0697`).

## 1. Verified Data-Flow Trace (Before CAP-02)
1. **Skill Identity & Approval**: `.agents/skills/<name>/SKILL.md` exists on disk while `src/core/skillRegistry.ts` exposes 5 static `CORE_SKILLS`. `src/worker/index.ts:71` keeps `skillRouter = new JarvisSkillRouter()` in module RAM; `POST /api/skills/:id/approve` (`:658`) calls synchronous `approveSkill()` rather than `approveSkillAsync()`.
2. **Quota Consumption**: `src/worker/index.ts:60` instantiates `quotaGuard = new QuotaGuard(50_000)` in module RAM. `MockModelAdapter.generate()` and `GeminiModelAdapter.generate()` call `canConsume(estimatedTokens)` before inference and `record(tokensUsed)` after response receipt. `usage_daily` table exists in `migrations/0001_initial.sql` (UTC date `YYYY-MM-DD`), unused by `QuotaGuard`.
3. **Orchestration Prompt Assembly**: `SwarmOrchestrator.execute()` builds `${step.action}: ${prompt}` (`src/core/swarmOrchestrator.ts:119`) and passes it to `this.ai.generate({ agentId: step.agentId, prompt })` without invoking `JarvisSkillRouter`.

## 2. CAP-02 Implementation Architecture
1. **Migration (`migrations/0006_cap02_skills_quota.sql`)**:
   - Add `universal_skills`, `skill_approvals`, and `quota_usage_events` tables + targeted indexes, reusing existing `usage_daily` (`UTC YYYY-MM-DD`).
2. **Repositories (`src/core/cap02Repositories.ts`)**:
   - `SkillPersistenceRepository` (`D1SkillPersistenceRepository` + `InMemorySkillPersistenceRepository`) using prepared statements and D1 `batch()` for atomic approval/revocation + package state updates.
   - `QuotaRepository` (`D1QuotaRepository` + `InMemoryQuotaRepository`) using `db.batch()` + `INSERT ... ON CONFLICT DO UPDATE` for race-free atomic daily increments and `idempotency_key` deduplication (fail-closed when D1 persistence fails).
3. **Async Hash-Bound Approval & Revocation (`src/core/jarvisSkillRouter.ts` & `src/worker/index.ts`)**:
   - Enforce `approveSkillAsync()` (server-computed canonical SHA-256 package & content hashes, ignoring any client-supplied hashes), idempotent re-approval of identical hash/version, `POST /api/skills/:id/revoke`, and request-scoped D1 persistence.
4. **Level-0 / Level-1 / Level-2 Progressive Injection (`src/core/swarmOrchestrator.ts`)**:
   - Level 0 metadata discovery -> Level 1 role/relevance selection (`maxSkills = 2`) -> Level 2 hash re-verification + character budget cap (`maxChars = 4000`) -> injection with strict policy precedence + provenance tracking without expanding agent tool permissions.
