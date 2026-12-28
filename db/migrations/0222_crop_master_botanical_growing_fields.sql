-- =============================================================================
-- 0222_crop_master_botanical_growing_fields.sql
-- BR-257: the admin Crop Data "Add / Edit Crop" form is the crop-type master record. Its
-- botanical, growing and notes fields have no column yet.
--
-- crop_master.family          Crop family (e.g. Solanaceae).
-- crop_master.classification  Crop type / classification (e.g. Root vegetable).
-- crop_master.variety         Species / variety.
-- crop_master.suitable_zones  Zones the crop suits (free labels, admin-facing only).
-- crop_master.suitable_soils  Soils the crop suits (free labels, admin-facing only).
-- crop_master.notes           Admin notes.
--
-- All nullable: every existing crop keeps working untouched. None of them is ever returned by
-- the farmer-facing GET /farmers/me/crop-master (allow-list, BR-150).
--
-- crop_milestone_templates needs no change: BR-57b's guards already exist. UNIQUE
-- (crop_master_id, stage_code) (0036) is one stage per crop and uq_crop_milestone_template_universal
-- (0041) is one universal template per stage code. Stage order is a plain `sequence_order` that
-- BR-57b sorts on, and the BR-257 write assigns it 1..n itself.
-- =============================================================================

-- +migrate Up
ALTER TABLE crop_master
    ADD COLUMN family         text,
    ADD COLUMN classification text,
    ADD COLUMN variety        text,
    ADD COLUMN suitable_zones text[],
    ADD COLUMN suitable_soils text[],
    ADD COLUMN notes          text;

COMMENT ON COLUMN crop_master.family IS 'BR-257: crop family. Admin-only; never on the farmer crop list.';
COMMENT ON COLUMN crop_master.classification IS 'BR-257: crop type / classification. Admin-only.';
COMMENT ON COLUMN crop_master.variety IS 'BR-257: species / variety. Admin-only.';
COMMENT ON COLUMN crop_master.suitable_zones IS 'BR-257: suitable zone labels. Admin-only.';
COMMENT ON COLUMN crop_master.suitable_soils IS 'BR-257: suitable soil labels. Admin-only.';
COMMENT ON COLUMN crop_master.notes IS 'BR-257: admin notes. Admin-only.';

-- +migrate Down
ALTER TABLE crop_master
    DROP COLUMN IF EXISTS family,
    DROP COLUMN IF EXISTS classification,
    DROP COLUMN IF EXISTS variety,
    DROP COLUMN IF EXISTS suitable_zones,
    DROP COLUMN IF EXISTS suitable_soils,
    DROP COLUMN IF EXISTS notes;
