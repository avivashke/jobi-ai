-- Jobi AI — Phase 3.0: real email delivery (verification, password reset, magic links).
--
-- Every outbound message is written to `email_outbox` first, so delivery is auditable
-- and retryable. The mail bridge (`apps/mail-script`, Google Apps Script + Gmail)
-- pulls pending rows over an authenticated endpoint and reports back the result.
-- When RESEND_API_KEY is configured the API sends immediately instead of queueing.

PRAGMA foreign_keys = ON;

ALTER TABLE users ADD COLUMN email_verified_at TEXT;

-- Accounts that existed before verification shipped are treated as verified so nobody
-- is nagged about a message they never could have received.
UPDATE users SET email_verified_at = updated_at WHERE email_verified_at IS NULL;

CREATE TABLE IF NOT EXISTS auth_email_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  purpose TEXT NOT NULL,           -- verify_email | reset_password
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_auth_email_tokens_user ON auth_email_tokens(user_id, purpose);
CREATE INDEX IF NOT EXISTS idx_auth_email_tokens_expiry ON auth_email_tokens(expires_at);

CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,              -- verify_email | reset_password | magic_link
  to_email TEXT NOT NULL,
  to_name TEXT,
  subject TEXT NOT NULL,
  body_text TEXT NOT NULL,
  body_html TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | claimed | sent | failed
  provider TEXT,                   -- outbox | resend
  provider_message_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  claimed_at TEXT,
  claimed_by TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_email_outbox_status ON email_outbox(status, created_at);
CREATE INDEX IF NOT EXISTS idx_email_outbox_user ON email_outbox(user_id, created_at);
