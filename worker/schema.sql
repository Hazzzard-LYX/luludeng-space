CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY NOT NULL,
  author TEXT NOT NULL CHECK (length(author) BETWEEN 1 AND 50),
  content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 5000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  mood TEXT CHECK (mood IS NULL OR length(mood) <= 32),
  title TEXT CHECK (title IS NULL OR length(title) <= 30),
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_messages_visible_created_at
ON messages (visible, created_at, id);


CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  place TEXT NOT NULL CHECK (length(place) BETWEEN 1 AND 50),
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'visible', 'deleted')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_photos_status_created_at
ON photos (status, created_at, id);

CREATE TABLE IF NOT EXISTS places (
  name TEXT PRIMARY KEY NOT NULL CHECK (length(name) BETWEEN 1 AND 50),
  lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS hidden_static_photos (
  src TEXT PRIMARY KEY NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);


CREATE TABLE IF NOT EXISTS wishes (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL CHECK (owner IN ('lulu', 'dengdeng')),
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 200),
  created_at TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  done_at TEXT,
  done_by TEXT,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_wishes_owner ON wishes (owner, visible, created_at);

CREATE TABLE IF NOT EXISTS wish_allowance (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL CHECK (owner IN ('lulu', 'dengdeng')),
  delta INTEGER NOT NULL CHECK (delta <> 0 AND delta BETWEEN -20 AND 20),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 100),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wish_allowance_owner ON wish_allowance (owner, created_at);


CREATE TABLE IF NOT EXISTS map_pins (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 50),
  type TEXT NOT NULL CHECK (type IN ('footprint', 'wish')),
  lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  created_by TEXT,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);

CREATE INDEX IF NOT EXISTS idx_map_pins_visible ON map_pins (visible, created_at);

CREATE TABLE IF NOT EXISTS map_hidden (
  key TEXT PRIMARY KEY NOT NULL CHECK (length(key) <= 200),
  created_at TEXT NOT NULL
);

-- Food map (美食地图): places we ate, with photos stored in R2 under food/.
CREATE TABLE IF NOT EXISTS food_spots (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  city TEXT NOT NULL CHECK (length(city) BETWEEN 1 AND 50),
  address TEXT NOT NULL DEFAULT '' CHECK (length(address) <= 100),
  lat REAL NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng REAL NOT NULL CHECK (lng BETWEEN -180 AND 180),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5), -- old whole-star rating, superseded by stars
  stars REAL CHECK (stars IS NULL OR (stars BETWEEN 0.5 AND 5 AND stars * 2 = CAST(stars * 2 AS INTEGER))), -- half stars, superseded by score
  score REAL CHECK (score IS NULL OR (score BETWEEN 0.1 AND 5 AND abs(score * 10 - round(score * 10)) < 0.000001)),
  visited_on TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_food_spots_visible ON food_spots (visible, visited_on);

CREATE TABLE IF NOT EXISTS food_photos (
  id TEXT PRIMARY KEY NOT NULL,
  spot_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_food_photos_spot ON food_photos (spot_id, visible);

-- 需求反馈 (feedback board): website feature requests / bug reports from lulu & dengdeng.
CREATE TABLE IF NOT EXISTS feedback_items (
  id TEXT PRIMARY KEY NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('bug', 'feature', 'other')),
  content TEXT NOT NULL CHECK (length(content) BETWEEN 1 AND 500),
  created_by TEXT,
  created_at TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  done_at TEXT,
  done_by TEXT,
  done_note TEXT CHECK (done_note IS NULL OR length(done_note) <= 200),
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1)),
  deleted_by TEXT,
  deleted_at TEXT,
  deleted_reason TEXT CHECK (deleted_reason IS NULL OR length(deleted_reason) <= 100)
);

CREATE INDEX IF NOT EXISTS idx_feedback_visible_created_at
ON feedback_items (visible, created_at, id);

-- Trip packing lists (物品清单), e.g. for the Georgia trip page (georgia.html).
CREATE TABLE IF NOT EXISTS packing_items (
  id TEXT PRIMARY KEY NOT NULL,
  trip TEXT NOT NULL CHECK (length(trip) BETWEEN 1 AND 30),
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 60),
  category TEXT NOT NULL CHECK (category IN ('docs', 'clothes', 'electronics', 'toiletries', 'health', 'other')),
  owner TEXT NOT NULL DEFAULT 'both' CHECK (owner IN ('lulu', 'dengdeng', 'both')),
  packed INTEGER NOT NULL DEFAULT 0 CHECK (packed IN (0, 1)), -- overall state, from the two ticks below
  packed_lulu INTEGER NOT NULL DEFAULT 0 CHECK (packed_lulu IN (0, 1)),
  packed_dengdeng INTEGER NOT NULL DEFAULT 0 CHECK (packed_dengdeng IN (0, 1)),
  packed_by TEXT,
  packed_at TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_packing_items_trip ON packing_items (trip, visible, created_at);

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

-- Names given on the site to photos committed under assets/ (uploaded photos keep theirs in photos.name).
CREATE TABLE IF NOT EXISTS static_photo_names (
  src TEXT PRIMARY KEY NOT NULL CHECK (length(src) <= 512),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  updated_at TEXT NOT NULL
);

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

-- 书架: movies watched and games played together (or wanted), with an optional cover in R2 under shelf/.
CREATE TABLE IF NOT EXISTS shelf_items (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('movie', 'game')),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 60),
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'want')),
  done_on TEXT,
  rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  score_lulu REAL CHECK (score_lulu IS NULL OR (score_lulu BETWEEN 0.1 AND 5 AND abs(score_lulu * 10 - round(score_lulu * 10)) < 0.000001)),
  score_dengdeng REAL CHECK (score_dengdeng IS NULL OR (score_dengdeng BETWEEN 0.1 AND 5 AND abs(score_dengdeng * 10 - round(score_dengdeng * 10)) < 0.000001)),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  cover_key TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_shelf_items_kind ON shelf_items (visible, kind, created_at);

-- Hand-arranged page layouts (home-layout.js): one JSON layout per page, shared by both of us.
-- The row page = 'home-theme' holds the home page's background photo and style instead (home-theme.js).
CREATE TABLE IF NOT EXISTS site_layouts (
  page TEXT PRIMARY KEY NOT NULL CHECK (length(page) BETWEEN 1 AND 30),
  layout TEXT NOT NULL CHECK (length(layout) <= 4096),
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- 美食地图: each person's own score, 0.1-5.0 in steps of 0.1. The old shared score (score, or the older
-- stars / rating) is copied to the score of whoever added the spot and is no longer written.
ALTER TABLE food_spots ADD COLUMN score_lulu REAL CHECK (score_lulu IS NULL OR (score_lulu BETWEEN 0.1 AND 5 AND abs(score_lulu * 10 - round(score_lulu * 10)) < 0.000001));
ALTER TABLE food_spots ADD COLUMN score_dengdeng REAL CHECK (score_dengdeng IS NULL OR (score_dengdeng BETWEEN 0.1 AND 5 AND abs(score_dengdeng * 10 - round(score_dengdeng * 10)) < 0.000001));
UPDATE food_spots SET score_lulu = round(COALESCE(score, stars, rating), 1) WHERE COALESCE(score, stars, rating) IS NOT NULL AND created_by = 'lulu' AND score_lulu IS NULL;
UPDATE food_spots SET score_dengdeng = round(COALESCE(score, stars, rating), 1) WHERE COALESCE(score, stars, rating) IS NOT NULL AND created_by = 'dengdeng' AND score_dengdeng IS NULL;

-- 书架: the months we played a game (runs or scattered months), e.g. "2026-03,2026-04,2026-08".
ALTER TABLE shelf_items ADD COLUMN play_months TEXT CHECK (play_months IS NULL OR length(play_months) <= 1000);

PRAGMA optimize;
