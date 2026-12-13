-- =============================================================================
-- 0215_soil_classification_config.sql
-- BR-40: the soil classification bands. Every soil label (organic carbon, pH,
-- EC, TDS, N, P, K) is computed by soil.service.ts classifySoilMetric from
-- these rows: reading < low -> belowLabel, reading > high -> aboveLabel, else
-- insideLabel (low and high are both INSIDE). soil.repo.ts
-- getClassificationBands answers 503 until all seven keys exist.
-- Owner-approved values from the design; resolves docs/rules.md open
-- contradiction 15.
-- =============================================================================

-- +migrate Up
-- DO NOTHING, not DO UPDATE: re-running must never overwrite a value an admin
-- has since changed.
--
-- EC: the design says <= 1.0 dS/m is Normal, (1.0, 2.0] Slight, > 2.0 Saline.
-- soil_tests.ec_ds_per_m is numeric(5,2), so every stored reading is a multiple
-- of 0.01; low = 1.01 makes exactly 1.00 fall below it (Normal) while 1.01 is
-- Slight.
--
-- TDS: the design only defines Good within 0-500 ppm; High above 500 is an
-- owner-approved label that is not in the design.
INSERT INTO system_config (key, value, data_type, description) VALUES
    ('soil.classification.organic_carbon',
     '{"low": 0.51, "high": 0.75, "belowLabel": "Low", "insideLabel": "Medium", "aboveLabel": "High"}'::jsonb,
     'json',
     'BR-40: organic carbon (%) bands. < 0.51 Low, 0.51-0.75 Medium, > 0.75 High.'),
    ('soil.classification.ph',
     '{"low": 6.0, "high": 7.5, "belowLabel": "Acidic", "insideLabel": "Good", "aboveLabel": "Alkaline"}'::jsonb,
     'json',
     'BR-40: pH bands. < 6.0 Acidic, 6.0-7.5 Good, > 7.5 Alkaline.'),
    ('soil.classification.ec',
     '{"low": 1.01, "high": 2.0, "belowLabel": "Normal", "insideLabel": "Slight", "aboveLabel": "Saline"}'::jsonb,
     'json',
     'BR-40: EC (dS/m) bands. <= 1.00 Normal, 1.01-2.00 Slight, > 2.00 Saline. low is 1.01 (not 1.0) because readings are numeric(5,2) and the design puts exactly 1.0 in Normal.'),
    ('soil.classification.tds',
     '{"low": 0, "high": 500, "belowLabel": "Good", "insideLabel": "Good", "aboveLabel": "High"}'::jsonb,
     'json',
     'BR-40: TDS (ppm) bands. 0-500 Good, > 500 High (High is an owner-approved label; the design only defines Good).'),
    ('soil.classification.nitrogen',
     '{"low": 280, "high": 560, "belowLabel": "Low", "insideLabel": "Medium", "aboveLabel": "High"}'::jsonb,
     'json',
     'BR-40: available nitrogen (kg/ha) bands. < 280 Low, 280-560 Medium, > 560 High.'),
    ('soil.classification.phosphorus',
     '{"low": 10, "high": 25, "belowLabel": "Low", "insideLabel": "Medium", "aboveLabel": "High"}'::jsonb,
     'json',
     'BR-40: available phosphorus (kg/ha) bands. < 10 Low, 10-25 Medium, > 25 High.'),
    ('soil.classification.potassium',
     '{"low": 110, "high": 280, "belowLabel": "Low", "insideLabel": "Good", "aboveLabel": "High"}'::jsonb,
     'json',
     'BR-40: available potassium (kg/ha) bands. < 110 Low, 110-280 Good, > 280 High.')
ON CONFLICT (key) DO NOTHING;

-- +migrate Down
DELETE FROM system_config WHERE key IN (
    'soil.classification.organic_carbon',
    'soil.classification.ph',
    'soil.classification.ec',
    'soil.classification.tds',
    'soil.classification.nitrogen',
    'soil.classification.phosphorus',
    'soil.classification.potassium'
);
