-- AEGIS 3.0 Phase 8.0 Incremental D1 Migration
-- Growth & Client Acquisition (Agent 10)

CREATE TABLE IF NOT EXISTS sales_business_profiles (
  id TEXT PRIMARY KEY,
  studio_name TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'en',
  pricing_authority TEXT NOT NULL DEFAULT 'OWNER_ONLY',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales_service_catalog (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sales_prospects (
  id TEXT PRIMARY KEY,
  business_name TEXT NOT NULL,
  category TEXT NOT NULL,
  location TEXT NOT NULL,
  contact_source_url TEXT NOT NULL,
  public_email TEXT,
  public_phone TEXT,
  lead_score INTEGER NOT NULL DEFAULT 0,
  classification TEXT NOT NULL DEFAULT 'COLD',
  do_not_contact INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales_faq (
  id TEXT PRIMARY KEY,
  question TEXT NOT NULL,
  approved_answer TEXT,
  status TEXT NOT NULL DEFAULT 'UNANSWERED',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales_do_not_contact (
  contact_identifier TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sales_call_sessions (
  id TEXT PRIMARY KEY,
  prospect_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'SIMULATED',
  transcript TEXT NOT NULL,
  outcome TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
