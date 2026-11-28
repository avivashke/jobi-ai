-- Jobi AI — Multi-user email + password accounts (opens sign-up to any user).
-- Sessions (`auth_sessions`) and magic links (`auth_magic_links`) already exist in 0001.
-- Passwords are stored as PBKDF2-HMAC-SHA256 (per-user salt + iteration count), never in plain text.

PRAGMA foreign_keys = ON;

ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN password_salt TEXT;
ALTER TABLE users ADD COLUMN password_iterations INTEGER;
ALTER TABLE users ADD COLUMN password_updated_at TEXT;
ALTER TABLE users ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN locked_until TEXT;
