-- Milestone 01.7.6: Durable verified memory recall table (additive, preserves CAP-07 tables)
CREATE TABLE IF NOT EXISTS verified_memory_records (
  normalized_key TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  original_query TEXT NOT NULL,
  answer TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT 'general',
  verification_status TEXT NOT NULL CHECK (verification_status IN ('verified', 'unverified', 'superseded')),
  confidence REAL NOT NULL,
  source TEXT NOT NULL,
  evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  approved_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  superseded_by TEXT,
  history_json TEXT NOT NULL DEFAULT '[]',
  record_mac TEXT
);

CREATE INDEX IF NOT EXISTS idx_verified_memory_status
  ON verified_memory_records (verification_status, updated_at DESC);
