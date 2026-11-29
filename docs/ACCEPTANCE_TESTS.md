# AEGIS 3.0 — Acceptance Tests

## Phase 1 Acceptance Criteria
1. **9-Agent Registry**: Exactly 9 logical agents (`jarvis` through `document`) are registered and queryable.
2. **Skill Registry**: Core skills are registered with input/output/permission metadata.
3. **Security Gateway**: Denies unauthorised actions (e.g., JARVIS attempting `finance:transfer` or `security:modify_policy`) and logs to `audit_logs`.
4. **Task Persistence**: Tasks can be created, listed, and updated in D1 (or in-memory/SQLite test store).
5. **Provider-Neutral AI Adapter**: `MockModelAdapter` generates deterministic responses and respects quota limits (pauses when quota exhausted).
6. **Health Endpoint**: `GET /api/health` returns operational status and agent/provider summary.
7. **Dashboard**: React + Vite dashboard builds cleanly and renders the JARVIS Command Center, 9-agent status, tasks, and security/usage views.
