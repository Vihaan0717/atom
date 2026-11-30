-- Migration 0011: Voice Sessions, Contact Aliases, Place Search Audits & Telephony Records (VOICE-01)
-- Safe, idempotent table definitions adhering to D1 SQLite specifications.

CREATE TABLE IF NOT EXISTS voice_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  language_preference TEXT NOT NULL DEFAULT 'en-IN',
  state TEXT NOT NULL DEFAULT 'active', -- 'active' | 'paused' | 'closed'
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_contact_aliases (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  alias_label TEXT NOT NULL, -- e.g., 'mother', 'brother', 'office', 'manager'
  contact_name TEXT NOT NULL,
  phone_e164 TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_voice_contact_aliases_user_alias
  ON voice_contact_aliases (user_id, alias_label);

CREATE TABLE IF NOT EXISTS place_search_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL DEFAULT 'owner',
  query_text TEXT NOT NULL,
  intent_type TEXT NOT NULL,
  resolved_location TEXT,
  result_count INTEGER NOT NULL DEFAULT 0,
  selected_place_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_calls (
  id TEXT PRIMARY KEY,
  task_id TEXT,
  recipient_phone TEXT NOT NULL,
  recipient_type TEXT NOT NULL, -- 'personal' | 'business'
  purpose TEXT NOT NULL,
  approved_message TEXT,
  status TEXT NOT NULL DEFAULT 'awaiting_user_confirmation', -- 'awaiting_user_confirmation' | 'dialing' | 'in_progress' | 'completed' | 'failed' | 'rejected'
  call_sid TEXT,
  provider TEXT NOT NULL DEFAULT 'exotel',
  consent_token TEXT,
  duration_seconds INTEGER DEFAULT 0,
  recording_enabled INTEGER NOT NULL DEFAULT 0, -- DPDP 2025 default 0 (OFF)
  summary TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_voice_calls_task_id
  ON voice_calls (task_id);
