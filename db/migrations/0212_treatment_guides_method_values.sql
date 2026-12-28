-- =============================================================================
-- 0212_treatment_guides_method_values.sql
-- Widen treatment_guides.method to the guide types the admin form offers
-- (preventive, curative, IPM, nutritional, organic treatment). The app sends
-- these values directly, so the CHECK must accept them or inserts 500.
-- =============================================================================

-- +migrate Up
ALTER TABLE treatment_guides DROP CONSTRAINT IF EXISTS treatment_guides_method_check;
ALTER TABLE treatment_guides ADD CONSTRAINT treatment_guides_method_check
  CHECK (method IN ('organic', 'chemical', 'biological', 'cultural',
                    'preventive', 'curative', 'integrated_pest_management',
                    'nutritional', 'organic_treatment'));

-- +migrate Down
ALTER TABLE treatment_guides DROP CONSTRAINT IF EXISTS treatment_guides_method_check;
ALTER TABLE treatment_guides ADD CONSTRAINT treatment_guides_method_check
  CHECK (method IN ('organic', 'chemical', 'biological', 'cultural'));
