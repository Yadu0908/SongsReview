-- Phase 2 Step 4: anonymous listen stats (no IP addresses or personal data)

CREATE TABLE IF NOT EXISTS song_stats (
  song_id TEXT PRIMARY KEY,
  total_plays INTEGER NOT NULL DEFAULT 0,
  full_listens INTEGER NOT NULL DEFAULT 0,
  percent_sum INTEGER NOT NULL DEFAULT 0,
  session_count INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS song_listeners (
  song_id TEXT NOT NULL,
  listener_hash TEXT NOT NULL,
  first_played_ms INTEGER NOT NULL,
  last_played_ms INTEGER NOT NULL,
  PRIMARY KEY (song_id, listener_hash),
  FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_song_listeners_hash
  ON song_listeners(listener_hash);

CREATE TABLE IF NOT EXISTS listen_rate_limits (
  listener_hash TEXT PRIMARY KEY,
  window_start_ms INTEGER NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0
);
