-- Day-by-day trip notes (行程备忘), e.g. 12.8-12.21 on the Georgia trip page.
CREATE TABLE IF NOT EXISTS trip_notes (
  id TEXT PRIMARY KEY NOT NULL,
  trip TEXT NOT NULL CHECK (length(trip) BETWEEN 1 AND 30),
  day TEXT NOT NULL CHECK (length(day) = 10),
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 200),
  created_by TEXT,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_trip_notes_day ON trip_notes (trip, visible, day, created_at);
