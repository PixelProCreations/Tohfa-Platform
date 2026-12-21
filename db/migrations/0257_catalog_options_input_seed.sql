-- =============================================================================
-- 0257_catalog_options_input_seed.sql
-- BR-306: the initial APPLICATION_METHOD and INPUT_PURPOSE rows are exactly the
-- values the farmer app had typed in (fertigationCatalogue.ts METHOD_LABELS and
-- inputDetails.ts PURPOSE_CODES), so nothing a farmer could pick, or has already
-- stored, is lost. Purpose codes are kept as they are (crop_inputs.purpose holds
-- them). English labels; name_ta is left NULL until a native speaker supplies it.
-- Idempotent: an existing row with the same kind and name is left untouched.
-- =============================================================================

-- +migrate Up
INSERT INTO catalog_options (kind, code, name, sort_order)
VALUES
    ('APPLICATION_METHOD', NULL, 'Drench',             10),
    ('APPLICATION_METHOD', NULL, 'Foliar spray',       20),
    ('APPLICATION_METHOD', NULL, 'Drip irrigation',    30),
    ('APPLICATION_METHOD', NULL, 'Soil incorporation', 40),
    ('APPLICATION_METHOD', NULL, 'Broadcasting',       50),
    ('APPLICATION_METHOD', NULL, 'Root drench',        60),
    ('INPUT_PURPOSE', 'GENERAL_NUTRITION', 'General nutrition', 10),
    ('INPUT_PURPOSE', 'PEST_PREVENTION',   'Pest prevention',   20),
    ('INPUT_PURPOSE', 'DISEASE_CONTROL',   'Disease control',   30),
    ('INPUT_PURPOSE', 'SOIL_FERTILITY',    'Soil fertility',    40),
    ('INPUT_PURPOSE', 'FLOWERING_BOOSTER', 'Flowering booster', 50)
ON CONFLICT DO NOTHING;

-- +migrate Down
DELETE FROM catalog_options
 WHERE created_by IS NULL
   AND ((kind = 'APPLICATION_METHOD'
         AND name IN ('Drench', 'Foliar spray', 'Drip irrigation', 'Soil incorporation', 'Broadcasting', 'Root drench'))
     OR (kind = 'INPUT_PURPOSE'
         AND code IN ('GENERAL_NUTRITION', 'PEST_PREVENTION', 'DISEASE_CONTROL', 'SOIL_FERTILITY', 'FLOWERING_BOOSTER')));
