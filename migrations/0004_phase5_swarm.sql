-- AEGIS 3.0 Phase 5 Incremental D1 Migration
-- Live Swarm Runtime, Dynamic Specialist Workers, DAG Workflows, CI/CD & Browser Lab

CREATE TABLE IF NOT EXISTS swarm_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  event_type TEXT NOT NULL,
  task_id TEXT,
  workflow_id TEXT,
  agent_id TEXT,
  worker_id TEXT,
  correlation_id TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS worker_instances (
  id TEXT PRIMARY KEY,
  parent_agent_id TEXT NOT NULL,
  specialist_role TEXT NOT NULL,
  task_id TEXT NOT NULL,
  workflow_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CREATED',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  error_details TEXT
);

CREATE TABLE IF NOT EXISTS workflow_definitions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  nodes_json TEXT NOT NULL,
  edges_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ci_pipeline_runs (
  id TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  branch TEXT NOT NULL,
  commit_sha TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  stages_json TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS browser_sessions (
  id TEXT PRIMARY KEY,
  target_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'idle',
  page_title TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_swarm_events_wf ON swarm_events(workflow_id);
CREATE INDEX IF NOT EXISTS idx_worker_instances_wf ON worker_instances(workflow_id);
