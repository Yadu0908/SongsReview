-- Add optional static plain-text lyrics (max 10,000 characters enforced by the Worker).
-- Lyrics are only queried on single-song detail endpoints, never in songs lists.

ALTER TABLE songs ADD COLUMN lyrics TEXT NOT NULL DEFAULT '';
ALTER TABLE pending_uploads ADD COLUMN lyrics TEXT NOT NULL DEFAULT '';
