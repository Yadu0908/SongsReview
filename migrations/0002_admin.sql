-- Phase 2 Step 3: admin storage accounting, rate limiting, and streaming upload tracking

ALTER TABLE songs ADD COLUMN cover_size_bytes INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS login_attempts (
  ip_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  window_start_ms INTEGER NOT NULL,
  blocked_until_ms INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pending_uploads (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  allow_download INTEGER NOT NULL DEFAULT 1 CHECK (allow_download IN (0, 1)),
  audio_key TEXT NOT NULL,
  audio_format TEXT NOT NULL CHECK (audio_format IN ('WAV', 'FLAC')),
  audio_size_bytes INTEGER NOT NULL CHECK (audio_size_bytes >= 0),
  duration REAL NOT NULL DEFAULT 0,
  audio_uploaded INTEGER NOT NULL DEFAULT 0 CHECK (audio_uploaded IN (0, 1)),
  cover_key TEXT,
  cover_size_bytes INTEGER NOT NULL DEFAULT 0,
  cover_content_type TEXT,
  cover_uploaded INTEGER NOT NULL DEFAULT 0 CHECK (cover_uploaded IN (0, 1)),
  created_at TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL
);
