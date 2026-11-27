-- Jobi AI Phase 2 Schema — Career Coach, stored preferences, and free-LLM usage counters.
-- Rule: Every domain table carries user_id TEXT NOT NULL and every query filters by it.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS kb_preferences (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pref_key TEXT NOT NULL,
  label TEXT NOT NULL,
  value TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  source TEXT NOT NULL DEFAULT 'coach',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, pref_key),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_kb_preferences_user ON kb_preferences(user_id);

CREATE TABLE IF NOT EXISTS coach_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'deep_dive_role',
  target_role_id TEXT,
  target_job_text TEXT,
  local_only INTEGER NOT NULL DEFAULT 0,
  language TEXT NOT NULL DEFAULT 'he',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (target_role_id) REFERENCES kb_roles(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_coach_sessions_user_updated ON coach_sessions(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS coach_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  provider TEXT,
  model TEXT,
  pii_redacted_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id) REFERENCES coach_sessions(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_coach_messages_session ON coach_messages(session_id, created_at);

CREATE TABLE IF NOT EXISTS coach_suggestions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  rationale TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  applied_entity_id TEXT,
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (session_id) REFERENCES coach_sessions(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_coach_suggestions_user_status ON coach_suggestions(user_id, status);
CREATE INDEX IF NOT EXISTS idx_coach_suggestions_session ON coach_suggestions(session_id);

-- Daily free-LLM usage counters per user (D1, never KV: KV is capped at 1,000 writes/day).
CREATE TABLE IF NOT EXISTS llm_usage_daily (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  total_calls INTEGER NOT NULL DEFAULT 0,
  cache_hits INTEGER NOT NULL DEFAULT 0,
  pii_redactions INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, day),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
