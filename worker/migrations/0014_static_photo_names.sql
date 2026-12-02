-- Names given on the site to photos committed under assets/ (uploaded photos keep theirs in photos.name).
CREATE TABLE IF NOT EXISTS static_photo_names (
  src TEXT PRIMARY KEY NOT NULL CHECK (length(src) <= 512),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  updated_at TEXT NOT NULL
);
