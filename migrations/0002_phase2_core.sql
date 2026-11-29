-- AEGIS 3.0 Phase 2 Incremental D1 Migration
-- Preserves 0001_initial.sql tables and adds Phase 2 persistence.

ALTER TABLE tasks ADD COLUMN assigned_workflow TEXT;

ALTER TABLE workflow_runs ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE workflow_runs ADD COLUMN failure_details TEXT;

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  workflow_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  input_summary TEXT NOT NULL,
  output_summary TEXT,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  error_details TEXT,
  FOREIGN KEY (workflow_id) REFERENCES workflow_runs(id)
);

CREATE TABLE IF NOT EXISTS agent_messages (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  workflow_id TEXT NOT NULL,
  sender_agent TEXT NOT NULL,
  receiver_agent TEXT NOT NULL,
  message_type TEXT NOT NULL,
  payload TEXT NOT NULL, -- JSON
  status TEXT NOT NULL DEFAULT 'pending',
  correlation_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  delivered_at TEXT,
  FOREIGN KEY (task_id) REFERENCES tasks(id),
  FOREIGN KEY (workflow_id) REFERENCES workflow_runs(id)
);

CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  proposed_decision TEXT NOT NULL,
  rationale TEXT NOT NULL,
  evidence_references TEXT NOT NULL, -- JSON array
  audit_outcome TEXT NOT NULL, -- 'approved' | 'rejected' | 'needs_revision'
  final_status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (task_id) REFERENCES tasks(id)
);

CREATE INDEX IF NOT EXISTS idx_agent_runs_workflow ON agent_runs(workflow_id);
CREATE INDEX IF NOT EXISTS idx_agent_messages_task ON agent_messages(task_id);
CREATE INDEX IF NOT EXISTS idx_agent_messages_workflow ON agent_messages(workflow_id);
CREATE INDEX IF NOT EXISTS idx_decisions_task ON decisions(task_id);
