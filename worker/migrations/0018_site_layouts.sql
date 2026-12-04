-- Hand-arranged page layouts (home-layout.js): one JSON layout per page, shared by both of us.
CREATE TABLE IF NOT EXISTS site_layouts (
  page TEXT PRIMARY KEY NOT NULL CHECK (length(page) BETWEEN 1 AND 30),
  layout TEXT NOT NULL CHECK (length(layout) <= 4096),
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
