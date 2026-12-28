-- =============================================================================
-- 0258_crop_reference_values.sql
-- BR-307: per-crop reference values an admin sets on the crop master: the ideal
-- soil pH range and the recommended N, P and K in kg per hectare. The farmer
-- sees them on the Log Fertigation reference card (labelled N/P/K kg/ha) and
-- next to what they applied (the NPK contribution of a planting). They are
-- static admin-typed numbers: nothing computes, adjusts or suggests from them
-- (BR-38). One row per crop; every value optional.
--
-- Unit: kg of nutrient per HECTARE for one crop cycle, because the farmer
-- screen shows kg/ha (owner, 2026-12-15). Note the different basis: the NPK
-- contribution endpoint reports kg of nutrient applied to the whole planting
-- (crop-inputs.service.ts getNpkContribution) and plots record area in acres.
-- The server never converts or compares them (BR-38).
-- =============================================================================

-- +migrate Up
CREATE TABLE IF NOT EXISTS crop_reference_values (
    crop_id        uuid PRIMARY KEY REFERENCES crop_master (id) ON DELETE CASCADE,
    soil_ph_min    numeric(3,1),
    soil_ph_max    numeric(3,1),
    n_kg_per_ha  numeric(8,2),
    p_kg_per_ha  numeric(8,2),
    k_kg_per_ha  numeric(8,2),
    note           text,
    updated_by     uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz,
    CONSTRAINT crop_reference_values_ph_range_chk CHECK (
        (soil_ph_min IS NULL OR (soil_ph_min >= 0 AND soil_ph_min <= 14)) AND
        (soil_ph_max IS NULL OR (soil_ph_max >= 0 AND soil_ph_max <= 14)) AND
        (soil_ph_min IS NULL OR soil_ph_max IS NULL OR soil_ph_min <= soil_ph_max)
    ),
    CONSTRAINT crop_reference_values_ph_pair_chk CHECK ((soil_ph_min IS NULL) = (soil_ph_max IS NULL)),
    CONSTRAINT crop_reference_values_npk_chk CHECK (
        (n_kg_per_ha IS NULL OR n_kg_per_ha >= 0) AND
        (p_kg_per_ha IS NULL OR p_kg_per_ha >= 0) AND
        (k_kg_per_ha IS NULL OR k_kg_per_ha >= 0)
    ),
    CONSTRAINT crop_reference_values_note_chk CHECK (note IS NULL OR char_length(note) <= 2000)
);

COMMENT ON TABLE crop_reference_values IS
    'BR-307: admin-set static reference values per crop (ideal soil pH range; recommended N/P/K in kg per hectare per crop cycle). Farmer-visible next to the planting''s NPK contribution. Never computed or used to auto-advise (BR-38).';

-- Own-table trigger only, as 0101 and 0237 do: the global app_attach_updated_at_triggers() would
-- re-attach the touch trigger to append-only tables whose own migrations dropped it (support_messages).
DROP TRIGGER IF EXISTS trg_crop_reference_values_touch_updated_at ON crop_reference_values;
CREATE TRIGGER trg_crop_reference_values_touch_updated_at BEFORE UPDATE ON crop_reference_values
    FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at();

-- +migrate Down
DROP TABLE IF EXISTS crop_reference_values;
