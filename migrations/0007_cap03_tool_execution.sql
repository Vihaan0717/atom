-- AEGIS 3.0 CAP-03 Migration: Bounded ReAct Tool Execution, Audit & Approval Persistence

CREATE TABLE IF NOT EXISTS tool_executions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  objective TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (
    status IN ('running', 'completed', 'failed', 'blocked_policy', 'awaiting_approval', 'budget_exhausted', 'cancelled', 'max_steps_reached')
  ),
  turn_count INTEGER NOT NULL DEFAULT 0,
  tool_call_count INTEGER NOT NULL DEFAULT 0,
  tokens_used INTEGER NOT NULL DEFAULT 0,
  final_output TEXT,
  error_details TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tool_calls (
  id TEXT PRIMARY KEY,
  execution_id TEXT NOT NULL,
  turn_number INTEGER NOT NULL,
  call_id TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  args_hash TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  policy_decision TEXT NOT NULL CHECK (policy_decision IN ('ALLOW', 'DENY', 'AWAITING_APPROVAL')),
  policy_reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('pending', 'awaiting_approval', 'completed', 'failed', 'denied', 'outcome_unknown', 'cancelled')
  ),
  retry_count INTEGER NOT NULL DEFAULT 0,
  observation_summary TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  FOREIGN KEY (execution_id) REFERENCES tool_executions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tool_approvals (
  id TEXT PRIMARY KEY,
  execution_id TEXT NOT NULL,
  tool_call_id TEXT NOT NULL,
  tool_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  args_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied')),
  decided_by TEXT,
  decided_at TEXT,
  reason TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (execution_id) REFERENCES tool_executions(id) ON DELETE CASCADE,
  FOREIGN KEY (tool_call_id) REFERENCES tool_calls(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_tool_executions_task_status ON tool_executions(task_id, status);
CREATE INDEX IF NOT EXISTS idx_tool_calls_exec_turn ON tool_calls(execution_id, turn_number);
CREATE INDEX IF NOT EXISTS idx_tool_approvals_status ON tool_approvals(status, created_at DESC);
