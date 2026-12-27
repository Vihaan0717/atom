-- Milestone 02.1.1: Durable Message Lifecycle & Recoverable Execution Claims
-- Additive-only migration; preserves all existing user data.

CREATE TABLE IF NOT EXISTS message_lifecycle (
  message_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  sender_agent TEXT NOT NULL,
  receiver_agent TEXT NOT NULL,
  state TEXT NOT NULL,
  attempts INTEGER NOT NULL,
  max_retries INTEGER NOT NULL,
  next_attempt_at_ms INTEGER NOT NULL,
  deadline_at_ms INTEGER NOT NULL,
  lease_owner TEXT,
  lease_expires_at_ms INTEGER,
  last_error TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_message_lifecycle_recoverable
  ON message_lifecycle (state, next_attempt_at_ms);

CREATE TABLE IF NOT EXISTS execution_claims (
  claim_key TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  status TEXT NOT NULL,
  lease_owner TEXT NOT NULL,
  lease_expires_at_ms INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
