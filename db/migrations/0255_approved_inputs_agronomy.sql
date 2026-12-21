-- =============================================================================
-- 0255_approved_inputs_agronomy.sql
-- BR-304: the approved-input master carries the agronomic fields a farmer log
-- needs, so the farmer app can pick an input instead of typing it: input type
-- and default unit (the same value sets as crop_inputs.input_type / unit, 0035
-- and 0085), pre-harvest interval, and the N-P-K percentages a farmer log
-- auto-fills from. The NPK checks copy BR-56 (crop_inputs): each 0-100, and the
-- three together at most 100 (assertNpkTotal in crop-inputs.service.ts). All
-- nullable: rows created before this migration have none of them, and they are
-- static admin-curated reference values, never computed (BR-38).
--
-- BR-305: a farmer may request a missing input. The request is a PENDING row
-- with only what a farmer knows (name, type, maybe the maker), so category and
-- manufacturer become nullable WHILE PENDING. An approved or inactive row must
-- still carry both: the admin completes them before approving.
-- =============================================================================

-- +migrate Up
ALTER TABLE approved_inputs
    ADD COLUMN IF NOT EXISTS input_type     text,
    ADD COLUMN IF NOT EXISTS default_unit   text,
    ADD COLUMN IF NOT EXISTS phi_days       integer,
    ADD COLUMN IF NOT EXISTS nitrogen_pct   numeric(5,2),
    ADD COLUMN IF NOT EXISTS phosphorus_pct numeric(5,2),
    ADD COLUMN IF NOT EXISTS potassium_pct  numeric(5,2);

ALTER TABLE approved_inputs DROP CONSTRAINT IF EXISTS approved_inputs_input_type_chk;
ALTER TABLE approved_inputs ADD CONSTRAINT approved_inputs_input_type_chk
    CHECK (input_type IS NULL OR input_type IN ('FERTILIZER', 'MANURE', 'BIO_INPUT', 'PESTICIDE', 'OTHER'));

ALTER TABLE approved_inputs DROP CONSTRAINT IF EXISTS approved_inputs_default_unit_chk;
ALTER TABLE approved_inputs ADD CONSTRAINT approved_inputs_default_unit_chk
    CHECK (default_unit IS NULL OR default_unit IN ('KG', 'LITRE', 'GRAM', 'ML', 'BAG', 'TONNE', 'OTHER'));

ALTER TABLE approved_inputs DROP CONSTRAINT IF EXISTS approved_inputs_phi_days_chk;
ALTER TABLE approved_inputs ADD CONSTRAINT approved_inputs_phi_days_chk
    CHECK (phi_days IS NULL OR (phi_days >= 0 AND phi_days <= 365));

ALTER TABLE approved_inputs DROP CONSTRAINT IF EXISTS approved_inputs_npk_range_chk;
ALTER TABLE approved_inputs ADD CONSTRAINT approved_inputs_npk_range_chk CHECK (
    (nitrogen_pct   IS NULL OR (nitrogen_pct   >= 0 AND nitrogen_pct   <= 100)) AND
    (phosphorus_pct IS NULL OR (phosphorus_pct >= 0 AND phosphorus_pct <= 100)) AND
    (potassium_pct  IS NULL OR (potassium_pct  >= 0 AND potassium_pct  <= 100))
);

ALTER TABLE approved_inputs DROP CONSTRAINT IF EXISTS approved_inputs_npk_total_chk;
ALTER TABLE approved_inputs ADD CONSTRAINT approved_inputs_npk_total_chk CHECK (
    coalesce(nitrogen_pct, 0) + coalesce(phosphorus_pct, 0) + coalesce(potassium_pct, 0) <= 100
);

ALTER TABLE approved_inputs ALTER COLUMN category DROP NOT NULL;
ALTER TABLE approved_inputs ALTER COLUMN manufacturer DROP NOT NULL;
ALTER TABLE approved_inputs DROP CONSTRAINT IF EXISTS approved_inputs_complete_unless_pending_chk;
ALTER TABLE approved_inputs ADD CONSTRAINT approved_inputs_complete_unless_pending_chk
    CHECK (status = 'PENDING' OR (category IS NOT NULL AND manufacturer IS NOT NULL));

COMMENT ON COLUMN approved_inputs.input_type IS
    'BR-304: same value set as crop_inputs.input_type. Copied into a farmer log when the farmer picks this input.';
COMMENT ON COLUMN approved_inputs.default_unit IS
    'BR-304: same value set as crop_inputs.unit. The unit a farmer log starts with; the quantity always starts empty (no invented default).';
COMMENT ON COLUMN approved_inputs.nitrogen_pct IS
    'BR-304 / BR-56: N % by weight, 0-100; N+P+K <= 100. Auto-fills crop_inputs.nitrogen_pct. Static admin value (BR-38).';

-- +migrate Down
-- A farmer request without a category or maker cannot satisfy the old NOT NULLs.
DELETE FROM approved_inputs WHERE category IS NULL OR manufacturer IS NULL;
ALTER TABLE approved_inputs DROP CONSTRAINT IF EXISTS approved_inputs_complete_unless_pending_chk;
ALTER TABLE approved_inputs ALTER COLUMN category SET NOT NULL;
ALTER TABLE approved_inputs ALTER COLUMN manufacturer SET NOT NULL;
ALTER TABLE approved_inputs
    DROP CONSTRAINT IF EXISTS approved_inputs_npk_total_chk,
    DROP CONSTRAINT IF EXISTS approved_inputs_npk_range_chk,
    DROP CONSTRAINT IF EXISTS approved_inputs_phi_days_chk,
    DROP CONSTRAINT IF EXISTS approved_inputs_default_unit_chk,
    DROP CONSTRAINT IF EXISTS approved_inputs_input_type_chk,
    DROP COLUMN IF EXISTS potassium_pct,
    DROP COLUMN IF EXISTS phosphorus_pct,
    DROP COLUMN IF EXISTS nitrogen_pct,
    DROP COLUMN IF EXISTS phi_days,
    DROP COLUMN IF EXISTS default_unit,
    DROP COLUMN IF EXISTS input_type;
