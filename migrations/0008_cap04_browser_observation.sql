-- AEGIS 3.0 CAP-04 Migration: Browser Observations, Visual QA Findings & Artifact Metadata
-- Preserves browser_sessions from 0004_phase5_swarm.sql.

CREATE TABLE IF NOT EXISTS browser_observations (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  viewport TEXT NOT NULL,
  snapshot_id TEXT NOT NULL,
  aria_summary TEXT NOT NULL,
  console_error_count INTEGER NOT NULL DEFAULT 0,
  network_error_count INTEGER NOT NULL DEFAULT 0,
  redacted INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS browser_findings (
  id TEXT PRIMARY KEY,
  observation_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  category TEXT NOT NULL CHECK (category IN ('functional', 'accessibility', 'responsive', 'visual', 'console_network')),
  description TEXT NOT NULL,
  expected TEXT NOT NULL,
  actual TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'fixed', 'verified')),
  evidence_artifact_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (observation_id) REFERENCES browser_observations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS browser_artifacts (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  redacted INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_browser_obs_task ON browser_observations(task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_browser_findings_obs ON browser_findings(observation_id, status);
CREATE INDEX IF NOT EXISTS idx_browser_artifacts_task ON browser_artifacts(task_id, created_at DESC);
