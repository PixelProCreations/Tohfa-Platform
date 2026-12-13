-- =============================================================================
-- 0241_price_window_inclusive_end.sql
-- BR-282: effective_to is the last day a price window is in force (inclusive).
-- A window that opens and closes on the same calendar day (effective_to =
-- effective_from) is therefore a valid one-day window, and closing today's
-- window to start a replacement tomorrow sets effective_to = effective_from.
-- Both the range CHECK constraints and fair_prices_no_overlap must share that
-- inclusive [) -> [] meaning so the database never raises 23514 on valid
-- next-day updates or misses single-day overlaps.
-- =============================================================================

-- +migrate Up
DO $$
DECLARE
    v_conflict_count integer;
BEGIN
    SELECT count(*) INTO v_conflict_count
      FROM fair_prices a
      JOIN fair_prices b
        ON a.crop_id = b.crop_id
       AND a.grade = b.grade
       AND a.id < b.id
       AND daterange(a.effective_from, a.effective_to, '[]')
           && daterange(b.effective_from, b.effective_to, '[]');

    IF v_conflict_count > 0 THEN
        RAISE EXCEPTION 'Cannot switch fair_prices_no_overlap to inclusive []: % overlapping pair(s) found', v_conflict_count;
    END IF;
END $$;

ALTER TABLE fair_prices DROP CONSTRAINT fair_prices_no_overlap;
ALTER TABLE fair_prices DROP CONSTRAINT fair_prices_range_chk;
ALTER TABLE fair_prices
    ADD CONSTRAINT fair_prices_range_chk
    CHECK (effective_to IS NULL OR effective_to >= effective_from);

ALTER TABLE fair_prices
    ADD CONSTRAINT fair_prices_no_overlap
    EXCLUDE USING gist (
        crop_id WITH =,
        grade WITH =,
        daterange(effective_from, effective_to, '[]') WITH &&
    );

ALTER TABLE retail_prices DROP CONSTRAINT retail_prices_range_chk;
ALTER TABLE retail_prices
    ADD CONSTRAINT retail_prices_range_chk
    CHECK (effective_to IS NULL OR effective_to >= effective_from);

-- +migrate Down
-- Intended behaviour: Down fails if any one-day window (effective_to = effective_from) exists.
ALTER TABLE retail_prices DROP CONSTRAINT retail_prices_range_chk;
ALTER TABLE retail_prices
    ADD CONSTRAINT retail_prices_range_chk
    CHECK (effective_to IS NULL OR effective_to > effective_from);

ALTER TABLE fair_prices DROP CONSTRAINT fair_prices_no_overlap;
ALTER TABLE fair_prices DROP CONSTRAINT fair_prices_range_chk;
ALTER TABLE fair_prices
    ADD CONSTRAINT fair_prices_range_chk
    CHECK (effective_to IS NULL OR effective_to > effective_from);

ALTER TABLE fair_prices
    ADD CONSTRAINT fair_prices_no_overlap
    EXCLUDE USING gist (
        crop_id WITH =,
        grade WITH =,
        daterange(effective_from, effective_to, '[)') WITH &&
    );
