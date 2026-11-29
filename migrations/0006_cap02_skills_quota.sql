-- AEGIS 3.0 CAP-02 Migration: Durable Skill Registry, Hash-Bound Approvals & Idempotent Quota Persistence
-- Reuses usage_daily (0001_initial.sql) for UTC YYYY-MM-DD rollups without modifying prior migrations.

CREATE TABLE IF NOT EXISTS universal_skills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  source_registry TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_commit TEXT,
  package_version TEXT NOT NULL DEFAULT '1.0.0',
  compatibility TEXT NOT NULL,
  execution_type TEXT NOT NULL,
  allowed_roles TEXT NOT NULL DEFAULT '["*"]', -- JSON array of AgentId or "*"
  trigger_hints TEXT NOT NULL DEFAULT '[]',    -- JSON array of trigger keywords
  content_hash TEXT NOT NULL,
  package_manifest_hash TEXT NOT NULL,
  package_files_json TEXT NOT NULL,            -- Canonical normalized PackageFileEntry[] JSON
  security_status TEXT NOT NULL DEFAULT 'UNREVIEWED',
  installed INTEGER NOT NULL DEFAULT 0 CHECK (installed IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
  invocation_count INTEGER NOT NULL DEFAULT 0 CHECK (invocation_count >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS skill_approvals (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL,
  package_version TEXT NOT NULL,
  approved_content_hash TEXT NOT NULL,
  approved_package_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'revoked')),
  approved_by TEXT NOT NULL,
  approved_at TEXT NOT NULL,
  revoked_by TEXT,
  revoked_at TEXT,
  reason TEXT,
  UNIQUE(skill_id, package_version, approved_package_hash),
  FOREIGN KEY (skill_id) REFERENCES universal_skills(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS quota_usage_events (
  idempotency_key TEXT PRIMARY KEY,
  scope_key TEXT NOT NULL DEFAULT 'global',
  utc_date TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  tokens_used INTEGER NOT NULL CHECK (tokens_used >= 0),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_universal_skills_active_status
  ON universal_skills(active, security_status);

CREATE INDEX IF NOT EXISTS idx_skill_approvals_skill_status
  ON skill_approvals(skill_id, status, approved_at DESC);

CREATE INDEX IF NOT EXISTS idx_quota_events_date_scope
  ON quota_usage_events(utc_date, scope_key);
