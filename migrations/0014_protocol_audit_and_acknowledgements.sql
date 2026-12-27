-- Milestone 02.0.4: Durable Inter-Agent Protocol Audit & Atomic Acknowledgements
-- Additive-only migration; preserves all existing user data.

CREATE TABLE IF NOT EXISTS protocol_audit_log (
  audit_id TEXT PRIMARY KEY,
  message_id TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  sender_agent TEXT NOT NULL,
  receiver_agent TEXT NOT NULL,
  action TEXT NOT NULL,
  reason TEXT,
  timestamp TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_protocol_audit_correlation
  ON protocol_audit_log (correlation_id, timestamp);

CREATE INDEX IF NOT EXISTS idx_protocol_audit_message
  ON protocol_audit_log (message_id);

CREATE TABLE IF NOT EXISTS protocol_acknowledgements (
  message_id TEXT PRIMARY KEY,
  receiver_agent TEXT NOT NULL,
  acknowledged_at TEXT NOT NULL
);
