-- 书架: movies watched and games played together (or wanted), with an optional cover in R2 under shelf/.
CREATE TABLE IF NOT EXISTS shelf_items (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('movie', 'game')),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'want')),
  done_on TEXT,
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  cover_key TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_shelf_items_kind ON shelf_items (visible, kind, created_at);
