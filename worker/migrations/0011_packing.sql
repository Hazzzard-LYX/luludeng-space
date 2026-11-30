-- Trip packing lists (物品清单), e.g. for the Georgia trip page (georgia.html).
CREATE TABLE IF NOT EXISTS packing_items (
  id TEXT PRIMARY KEY NOT NULL,
  trip TEXT NOT NULL CHECK (length(trip) BETWEEN 1 AND 30),
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 60),
  category TEXT NOT NULL CHECK (category IN ('docs', 'clothes', 'electronics', 'toiletries', 'health', 'other')),
  owner TEXT NOT NULL DEFAULT 'both' CHECK (owner IN ('lulu', 'dengdeng', 'both')),
  packed INTEGER NOT NULL DEFAULT 0 CHECK (packed IN (0, 1)),
  packed_by TEXT,
  packed_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_packing_items_trip ON packing_items (trip, visible, created_at);
