-- 书架: each person's own score, 0.1-5.0 in steps of 0.1. The old shared whole-heart `rating` is copied
-- to the score of whoever added the entry and is no longer written.
ALTER TABLE shelf_items ADD COLUMN score_lulu REAL CHECK (score_lulu IS NULL OR (score_lulu BETWEEN 0.1 AND 5 AND abs(score_lulu * 10 - round(score_lulu * 10)) < 0.000001));
ALTER TABLE shelf_items ADD COLUMN score_dengdeng REAL CHECK (score_dengdeng IS NULL OR (score_dengdeng BETWEEN 0.1 AND 5 AND abs(score_dengdeng * 10 - round(score_dengdeng * 10)) < 0.000001));
UPDATE shelf_items SET score_lulu = rating WHERE rating IS NOT NULL AND created_by = 'lulu' AND score_lulu IS NULL;
UPDATE shelf_items SET score_dengdeng = rating WHERE rating IS NOT NULL AND created_by = 'dengdeng' AND score_dengdeng IS NULL;
