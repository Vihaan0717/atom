# AEGIS 3.0 — Data Model (Cloudflare D1)

## Phase 1 Foundation Tables
- `agents` — The 9 permanent logical agent roles, status, and authority tier.
- `skills` — Registered reusable skills with version, required permissions, and status.
- `permissions` — Role-to-permission policy rules enforced by the Security Gateway.
- `tasks` — Persistent user and system tasks with status, assigned agent, and priority.
- `workflow_runs` — Execution state for multi-step workflows.
- `usage_daily` — Daily token/request usage tracking for ₹0 quota protection.
- `audit_logs` — Immutable log of permission checks (allowed/denied) and sensitive actions.

Future phases will add `agent_messages`, `knowledge_documents`, `knowledge_chunks`, `memory_items`, `content_projects`, `finance_transactions`, and `calendar_events` via versioned D1 migrations.

## CAP-02 Durable Skill & Quota Tables (`migrations/0006_cap02_skills_quota.sql`)
- `universal_skills` — Durable package registry (`id`, `package_version`, `allowed_roles`, `trigger_hints`, `content_hash`, `package_manifest_hash`, `package_files_json`, `security_status`, `installed`, `active`, `invocation_count`). Indexed by `(active, security_status)` via `idx_universal_skills_active_status` for Level-0 discovery.
- `skill_approvals` — Owner approval & revocation ledger (`skill_id`, `package_version`, `approved_content_hash`, `approved_package_hash`, `status`, `approved_by`, `approved_at`, `revoked_by`, `revoked_at`). Enforces `UNIQUE(skill_id, package_version, approved_package_hash)` and `idx_skill_approvals_skill_status (skill_id, status, approved_at DESC)`.
- `quota_usage_events` — Idempotent usage event log (`idempotency_key PRIMARY KEY`, `scope_key`, `utc_date`, `provider`, `model`, `agent_id`, `tokens_used`) paired atomically in D1 `batch()` with `usage_daily` UTC rollups. Indexed via covering `idx_quota_events_date_scope (utc_date, scope_key)`.
