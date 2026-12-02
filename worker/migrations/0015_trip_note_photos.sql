-- Photos attached to trip notes (行程备忘), stored in R2 under trip-notes/.
CREATE TABLE IF NOT EXISTS trip_note_photos (
  id TEXT PRIMARY KEY NOT NULL,
  note_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_trip_note_photos_note ON trip_note_photos (note_id, visible);
