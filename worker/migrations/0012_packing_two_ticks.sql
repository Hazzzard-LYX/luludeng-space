-- Packing list: one packed tick per person. Items for both need both ticks; `packed` keeps the
-- overall state. Existing ticks count for both people, so nothing already packed becomes unpacked.
ALTER TABLE packing_items ADD COLUMN packed_lulu INTEGER NOT NULL DEFAULT 0 CHECK (packed_lulu IN (0, 1));
ALTER TABLE packing_items ADD COLUMN packed_dengdeng INTEGER NOT NULL DEFAULT 0 CHECK (packed_dengdeng IN (0, 1));
UPDATE packing_items SET packed_lulu = packed, packed_dengdeng = packed;
