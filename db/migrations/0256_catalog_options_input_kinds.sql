-- =============================================================================
-- 0256_catalog_options_input_kinds.sql
-- BR-306: application methods and input purposes become admin-managed lists in
-- catalog_options (BR-274, 0237), so the farmer Input screens stop carrying
-- typed-in lists.
--
--   APPLICATION_METHOD  no code. crop_inputs.application_method stores the
--                       method's English name, exactly what the app sends
--                       today ("Drench", "Foliar spray" ...), like TOOL/FUEL_TYPE.
--   INPUT_PURPOSE       coded, like LIVESTOCK_SPECIES. crop_inputs.purpose stores
--                       a stable code (GENERAL_NUTRITION ...), BR-56k, so the code
--                       is immutable and a rename changes the label only.
--
-- A code is now unique per kind, not across kinds: a purpose code must not be
-- refused because a species happens to share it.
-- =============================================================================

-- +migrate Up
ALTER TABLE catalog_options DROP CONSTRAINT IF EXISTS catalog_options_kind_chk;
ALTER TABLE catalog_options ADD CONSTRAINT catalog_options_kind_chk CHECK (
    kind IN ('LIVESTOCK_SPECIES', 'LIVESTOCK_BREED', 'PLANT_TYPE', 'TOOL', 'EQUIPMENT', 'MACHINERY', 'FUEL_TYPE',
             'APPLICATION_METHOD', 'INPUT_PURPOSE')
);

ALTER TABLE catalog_options DROP CONSTRAINT IF EXISTS catalog_options_code_only_for_species_chk;
ALTER TABLE catalog_options DROP CONSTRAINT IF EXISTS catalog_options_code_only_for_coded_kinds_chk;
ALTER TABLE catalog_options ADD CONSTRAINT catalog_options_code_only_for_coded_kinds_chk
    CHECK ((kind IN ('LIVESTOCK_SPECIES', 'INPUT_PURPOSE')) = (code IS NOT NULL));

DROP INDEX IF EXISTS uq_catalog_options_code;
CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_options_kind_code
    ON catalog_options (kind, code) WHERE code IS NOT NULL;

COMMENT ON COLUMN catalog_options.code IS
    'BR-274 / BR-306: LIVESTOCK_SPECIES and INPUT_PURPOSE only, UPPER_SNAKE, unique per kind, immutable. The value the farmer record stores (livestock_animals.species, crop_inputs.purpose). Renaming changes name only.';

-- +migrate Down
DELETE FROM catalog_options WHERE kind IN ('APPLICATION_METHOD', 'INPUT_PURPOSE');
DROP INDEX IF EXISTS uq_catalog_options_kind_code;
CREATE UNIQUE INDEX IF NOT EXISTS uq_catalog_options_code ON catalog_options (code) WHERE code IS NOT NULL;
ALTER TABLE catalog_options DROP CONSTRAINT IF EXISTS catalog_options_code_only_for_coded_kinds_chk;
ALTER TABLE catalog_options ADD CONSTRAINT catalog_options_code_only_for_species_chk
    CHECK ((kind = 'LIVESTOCK_SPECIES') = (code IS NOT NULL));
ALTER TABLE catalog_options DROP CONSTRAINT IF EXISTS catalog_options_kind_chk;
ALTER TABLE catalog_options ADD CONSTRAINT catalog_options_kind_chk CHECK (
    kind IN ('LIVESTOCK_SPECIES', 'LIVESTOCK_BREED', 'PLANT_TYPE', 'TOOL', 'EQUIPMENT', 'MACHINERY', 'FUEL_TYPE')
);
