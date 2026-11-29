-- CAP-07: Persistent Agent Memory, Knowledge Ingestion, FTS5 Lexical Search & Evidence Grounding

CREATE TABLE IF NOT EXISTS knowledge_sources (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL,
  origin TEXT NOT NULL,
  scope TEXT NOT NULL,
  trust_label TEXT NOT NULL DEFAULT 'untrusted_reference',
  version INTEGER NOT NULL DEFAULT 1,
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ready',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_knowledge_sources_scope ON knowledge_sources (scope, status);

CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL,
  source_version INTEGER NOT NULL,
  scope TEXT NOT NULL,
  seq INTEGER NOT NULL,
  heading_path TEXT NOT NULL DEFAULT '',
  text_content TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_knowledge_chunks_source ON knowledge_chunks (source_id, source_version);

CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_chunks_fts USING fts5(
  chunk_id UNINDEXED,
  scope UNINDEXED,
  heading_path,
  text_content
);

CREATE TABLE IF NOT EXISTS memory_records (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  scope TEXT NOT NULL,
  lifecycle_state TEXT NOT NULL DEFAULT 'active',
  content TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  provenance_json TEXT NOT NULL,
  confidence_label TEXT NOT NULL DEFAULT 'single_source',
  superseded_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_records_scope ON memory_records (scope, lifecycle_state, category);

CREATE TABLE IF NOT EXISTS retrieval_runs (
  id TEXT PRIMARY KEY,
  query TEXT NOT NULL,
  scope TEXT NOT NULL,
  mode TEXT NOT NULL,
  result_count INTEGER NOT NULL DEFAULT 0,
  citation_ids_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
