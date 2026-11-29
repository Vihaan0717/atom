-- AEGIS 3.0 Phase 4 Incremental D1 Migration
-- Personal Intelligence: Calendar, Reminders, Finance Guardian, Briefings

CREATE TABLE IF NOT EXISTS calendar_connections (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'google',
  status TEXT NOT NULL DEFAULT 'disconnected',
  encrypted_refresh_token TEXT,
  scope TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS calendar_sync_state (
  connection_id TEXT PRIMARY KEY,
  next_sync_token TEXT,
  last_synced_at TEXT,
  FOREIGN KEY (connection_id) REFERENCES calendar_connections(id)
);

CREATE TABLE IF NOT EXISTS calendar_events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  start_iso TEXT NOT NULL,
  end_iso TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  is_all_day INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'confirmed'
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  due_at_iso TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  recurrence TEXT NOT NULL DEFAULT 'none',
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reminder_executions (
  id TEXT PRIMARY KEY,
  reminder_id TEXT NOT NULL,
  window_key TEXT NOT NULL,
  executed_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(reminder_id, window_key),
  FOREIGN KEY (reminder_id) REFERENCES reminders(id)
);

CREATE TABLE IF NOT EXISTS finance_transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL, -- 'income' | 'expense'
  amount_paise INTEGER NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  occurred_on TEXT NOT NULL,
  fingerprint TEXT NOT NULL UNIQUE,
  owner_scope TEXT NOT NULL DEFAULT 'analyst_isolated',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL UNIQUE,
  allocated_paise INTEGER NOT NULL,
  period TEXT NOT NULL DEFAULT 'monthly'
);

CREATE INDEX IF NOT EXISTS idx_calendar_start ON calendar_events(start_iso);
CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(due_at_iso);
CREATE INDEX IF NOT EXISTS idx_finance_date ON finance_transactions(occurred_on);
