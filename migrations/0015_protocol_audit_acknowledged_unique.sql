-- Milestone 02.0.5: Race-Safe Acknowledgement Audit Recovery
-- Additive-only migration; enforces at most one 'acknowledged' audit row per message_id.

CREATE UNIQUE INDEX IF NOT EXISTS idx_protocol_audit_unique_ack
  ON protocol_audit_log (message_id)
  WHERE action = 'acknowledged';
