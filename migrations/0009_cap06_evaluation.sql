-- CAP-06: Evaluation Infrastructure, Regression Prevention & Continuous Improvement

CREATE TABLE IF NOT EXISTS eval_datasets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  category TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS eval_cases (
  id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL,
  dataset_version TEXT NOT NULL,
  category TEXT NOT NULL,
  difficulty TEXT NOT NULL,
  provenance TEXT NOT NULL,
  spec_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_cases_dataset ON eval_cases (dataset_id, dataset_version);

CREATE TABLE IF NOT EXISTS eval_runs (
  id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL,
  dataset_version TEXT NOT NULL,
  environment TEXT NOT NULL,
  status TEXT NOT NULL,
  passed_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  total_count INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS eval_trials (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  status TEXT NOT NULL,
  trace_id TEXT,
  elapsed_ms INTEGER NOT NULL DEFAULT 0,
  tokens_used INTEGER,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_trials_run ON eval_trials (run_id);

CREATE TABLE IF NOT EXISTS eval_grader_results (
  id TEXT PRIMARY KEY,
  trial_id TEXT NOT NULL,
  grader_name TEXT NOT NULL,
  grader_version TEXT NOT NULL,
  outcome TEXT NOT NULL,
  score REAL,
  evidence_refs_json TEXT NOT NULL,
  rationale TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eval_grader_trial ON eval_grader_results (trial_id);

CREATE TABLE IF NOT EXISTS eval_findings (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  case_id TEXT NOT NULL,
  severity TEXT NOT NULL,
  category TEXT NOT NULL,
  summary TEXT NOT NULL,
  triage_state TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS improvement_proposals (
  id TEXT PRIMARY KEY,
  finding_id TEXT,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  hypothesis TEXT NOT NULL,
  baseline_hash TEXT NOT NULL,
  candidate_hash TEXT,
  approval_status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by TEXT,
  rollback_ref TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
