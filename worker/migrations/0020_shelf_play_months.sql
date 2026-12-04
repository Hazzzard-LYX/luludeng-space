-- 书架: the months we played a game (runs or scattered months), e.g. "2026-03,2026-04,2026-08".
ALTER TABLE shelf_items ADD COLUMN play_months TEXT CHECK (play_months IS NULL OR length(play_months) <= 1000);
