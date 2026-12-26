-- Phase 2 Step 2: Songs and versioned audio tracks

CREATE TABLE IF NOT EXISTS songs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_key TEXT,
  hidden INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  allow_download INTEGER NOT NULL DEFAULT 1 CHECK (allow_download IN (0, 1)),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS versions (
  id TEXT PRIMARY KEY,
  song_id TEXT NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  audio_key TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('WAV', 'FLAC')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  duration REAL NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (song_id, version_number),
  FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_songs_public_created
  ON songs(hidden, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_versions_song_latest
  ON versions(song_id, version_number DESC);
