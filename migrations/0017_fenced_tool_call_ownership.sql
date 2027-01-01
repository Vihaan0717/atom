-- Migration 0017: Fenced ownership, lease columns, and claimed/executing states for tool_calls
PRAGMA foreign_keys = OFF;

CREATE TABLE tool_calls_new (
  id TEXT PRIMARY KEY,
  execution_id TEXT NOT NULL REFERENCES tool_executions(id) ON DELETE CASCADE,
  turn_number INTEGER NOT NULL,
  call_id TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  args_hash TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  policy_decision TEXT NOT NULL CHECK (policy_decision IN ('ALLOW', 'DENY', 'AWAITING_APPROVAL')),
  policy_reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'awaiting_approval', 'claimed', 'executing', 'completed', 'failed', 'denied', 'outcome_unknown', 'cancelled')),
  retry_count INTEGER NOT NULL DEFAULT 0,
  observation_summary TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  claim_owner TEXT,
  claimed_at TEXT,
  lease_expires_at TEXT,
  execution_started_at TEXT
);

INSERT INTO tool_calls_new (
  id, execution_id, turn_number, call_id, tool_id, args_hash, idempotency_key,
  policy_decision, policy_reason, status, retry_count, observation_summary,
  duration_ms, created_at, completed_at
)
SELECT
  id, execution_id, turn_number, call_id, tool_id, args_hash, idempotency_key,
  policy_decision, policy_reason, status, retry_count, observation_summary,
  duration_ms, created_at, completed_at
FROM tool_calls;

DROP TABLE tool_calls;
ALTER TABLE tool_calls_new RENAME TO tool_calls;
CREATE INDEX IF NOT EXISTS idx_tool_calls_exec ON tool_calls(execution_id);

PRAGMA foreign_keys = ON;
