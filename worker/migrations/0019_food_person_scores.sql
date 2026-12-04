-- 美食地图: each person's own score, 0.1-5.0 in steps of 0.1. The old shared score (score, or the older
-- stars / rating) is copied to the score of whoever added the spot and is no longer written.
ALTER TABLE food_spots ADD COLUMN score_lulu REAL CHECK (score_lulu IS NULL OR (score_lulu BETWEEN 0.1 AND 5 AND abs(score_lulu * 10 - round(score_lulu * 10)) < 0.000001));
ALTER TABLE food_spots ADD COLUMN score_dengdeng REAL CHECK (score_dengdeng IS NULL OR (score_dengdeng BETWEEN 0.1 AND 5 AND abs(score_dengdeng * 10 - round(score_dengdeng * 10)) < 0.000001));
UPDATE food_spots SET score_lulu = round(COALESCE(score, stars, rating), 1) WHERE COALESCE(score, stars, rating) IS NOT NULL AND created_by = 'lulu' AND score_lulu IS NULL;
UPDATE food_spots SET score_dengdeng = round(COALESCE(score, stars, rating), 1) WHERE COALESCE(score, stars, rating) IS NOT NULL AND created_by = 'dengdeng' AND score_dengdeng IS NULL;
