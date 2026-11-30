-- Migration 0012: Adaptive Core A3 Experience-to-Learning Pipeline & Memory Curation
-- Persistent storage for experience events, learning proposals, contradictions, and draft evaluation benchmarks.

CREATE TABLE IF NOT EXISTS learning_experience_events (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  execution_id TEXT,
  agent_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'global',
  outcome TEXT NOT NULL, -- 'success' | 'failed' | 'partial' | 'cancelled' | 'unknown'
  summary TEXT NOT NULL,
  tool_call_count INTEGER NOT NULL DEFAULT 0,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  error_details TEXT,
  redacted_trace TEXT,
  idempotency_key TEXT UNIQUE NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_learning_experience_task_id
  ON learning_experience_events (task_id);

CREATE INDEX IF NOT EXISTS idx_learning_experience_scope
  ON learning_experience_events (scope);

CREATE TABLE IF NOT EXISTS learning_proposals (
  id TEXT PRIMARY KEY,
  experience_id TEXT,
  proposal_type TEXT NOT NULL, -- 'success_lesson' | 'failure_pattern' | 'tool_usage_lesson' | 'design_lesson' | 'environment_fact' | 'skill_proposal' | 'eval_case_proposal' | 'deprecated_or_contradicted'
  scope TEXT NOT NULL DEFAULT 'global',
  title TEXT NOT NULL,
  cause TEXT,
  symptom TEXT,
  attempt TEXT,
  verified_fix TEXT,
  confidence_rationale TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT', -- 'DRAFT' | 'REDACTED' | 'EVIDENCE_CHECKED' | 'REPRODUCTION_PENDING' | 'VERIFIED' | 'EVALUATION_PENDING' | 'APPROVAL_PENDING' | 'APPROVED' | 'ACTIVE' | 'REJECTED' | 'SUPERSEDED' | 'EXPIRED' | 'CONTRADICTED' | 'NEEDS_MORE_EVIDENCE'
  evidence_refs TEXT NOT NULL, -- JSON array of string references
  content_hash TEXT NOT NULL,
  deduplication_key TEXT NOT NULL,
  promoted_target_id TEXT,
  promoted_target_type TEXT,
  reviewed_by TEXT,
  rejection_reason TEXT,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  last_verified_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_learning_proposals_scope_status
  ON learning_proposals (scope, status);

CREATE INDEX IF NOT EXISTS idx_learning_proposals_dedup
  ON learning_proposals (deduplication_key);

CREATE TABLE IF NOT EXISTS learning_contradictions (
  id TEXT PRIMARY KEY,
  existing_proposal_id TEXT NOT NULL,
  conflicting_proposal_id TEXT NOT NULL,
  contradiction_type TEXT NOT NULL, -- 'direct_conflict' | 'stale_supersession' | 'environment_divergence'
  description TEXT NOT NULL,
  resolution_status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'superseded' | 'retained' | 'both_valid_scoped'
  resolved_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS learning_eval_cases (
  id TEXT PRIMARY KEY,
  proposal_id TEXT NOT NULL,
  category TEXT NOT NULL,
  goal TEXT NOT NULL,
  expected_outcome TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', -- 'draft' | 'approved' | 'rejected'
  created_at TEXT NOT NULL
);
