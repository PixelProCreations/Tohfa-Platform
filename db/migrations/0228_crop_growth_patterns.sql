-- =============================================================================
-- 0228_crop_growth_patterns.sql
-- BR-264 (owner decision 2026-12-08): a crop's growth stages are no longer the fixed seven of
-- BR-257. The admin crop form picks a GROWTH PATTERN that pre-fills a list of stages; the admin
-- then renames, re-days, removes, adds and reorders them freely, and the result is saved as that
-- crop's own milestone template (crop_milestone_templates rows with crop_master_id = the crop,
-- exactly where BR-257 already writes it). This migration only adds the reference data and the
-- columns that needs; it rewrites no existing row.
--
-- crop_growth_patterns / crop_growth_pattern_stages
--     Reference data the admin form cannot work without, so it is seeded HERE (the same approach
--     as 0036's universal milestone templates), idempotently (ON CONFLICT DO NOTHING). It is not
--     put in db/seed/001_reference.sql as well: one source only, so the two cannot drift. A
--     pattern's stages are a PREFILL only; nothing references them after the crop is saved.
--     Tamil names (name_ta) are NULL: they await a native speaker's review and are not invented.
--
-- crop_milestone_templates.stage_name_ta, farm_crop_milestones.stage_name_ta
--     The Tamil stage name, copied into the farmer's milestone at initialisation like stage_name
--     (BR-57b). Nullable, no default, NO BACKFILL: every existing row keeps stage_name_ta NULL.
--
-- crop_master.growth_pattern_key
--     The pattern the admin last picked, for display / prefill only. The template rows are the
--     truth. Nullable; ON DELETE SET NULL so retiring a pattern never touches a crop.
--
-- Example crops per pattern (guidance for the admin, not enforced):
--   root_bulb              carrot, beetroot, radish, garlic, leek
--   tuber                  potato
--   leaf_head              cabbage, cauliflower, broccoli, lettuce, spinach, celery
--   cut_greens             coriander, mint
--   pods                   beans, peas, rajma
--   short_fruiting_cereal  strawberry, passion fruit, finger millet
--   perennial_tree         orchard fruit, banana, pepper, cardamom, tea, coffee: a yearly cycle;
--                          the first harvest can take months or years, which the 3650-days-per-
--                          stage cap of the admin form allows.
--   standard               the seven BR-257 stages (names derive the legacy STAGE_ codes).
--
-- Number 0228: 0226 is reserved for another PR, 0227 exists.
-- =============================================================================

-- +migrate Up
CREATE TABLE crop_growth_patterns (
    key         text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{1,40}$'),
    name        text NOT NULL,
    name_ta     text,
    sort_order  integer NOT NULL,
    is_active   boolean NOT NULL DEFAULT true,
    created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE crop_growth_pattern_stages (
    pattern_key text NOT NULL REFERENCES crop_growth_patterns (key) ON DELETE CASCADE,
    sort_order  integer NOT NULL CHECK (sort_order >= 1),
    name        text NOT NULL,
    name_ta     text,
    PRIMARY KEY (pattern_key, sort_order)
);

COMMENT ON TABLE crop_growth_patterns IS
    'BR-264: growth patterns that pre-fill the admin crop form''s stages (reference data).';
COMMENT ON TABLE crop_growth_pattern_stages IS
    'BR-264: the ordered stage names of a growth pattern (a prefill; the crop template is the truth).';

INSERT INTO crop_growth_patterns (key, name, name_ta, sort_order)
VALUES
    ('root_bulb',             'Root & bulb',             NULL, 1),
    ('tuber',                 'Tuber',                   NULL, 2),
    ('leaf_head',             'Leaf & head',             NULL, 3),
    ('cut_greens',            'Cut greens',              NULL, 4),
    ('pods',                  'Pods',                    NULL, 5),
    ('short_fruiting_cereal', 'Short fruiting & cereal', NULL, 6),
    ('perennial_tree',        'Perennial & tree',        NULL, 7),
    ('standard',              'Standard (7 stages)',     NULL, 8)
ON CONFLICT DO NOTHING;

INSERT INTO crop_growth_pattern_stages (pattern_key, sort_order, name, name_ta)
VALUES
    ('root_bulb', 1, 'Sowing', NULL),
    ('root_bulb', 2, 'Germination', NULL),
    ('root_bulb', 3, 'Leaf growth', NULL),
    ('root_bulb', 4, 'Root/bulb filling', NULL),
    ('root_bulb', 5, 'Maturity', NULL),
    ('root_bulb', 6, 'Harvest', NULL),

    ('tuber', 1, 'Planting', NULL),
    ('tuber', 2, 'Sprouting', NULL),
    ('tuber', 3, 'Vine growth', NULL),
    ('tuber', 4, 'Tuber start', NULL),
    ('tuber', 5, 'Tuber bulking', NULL),
    ('tuber', 6, 'Maturity', NULL),
    ('tuber', 7, 'Harvest', NULL),

    ('leaf_head', 1, 'Nursery sowing', NULL),
    ('leaf_head', 2, 'Transplant', NULL),
    ('leaf_head', 3, 'Establishment', NULL),
    ('leaf_head', 4, 'Leaf growth', NULL),
    ('leaf_head', 5, 'Head/curd forming', NULL),
    ('leaf_head', 6, 'Harvest', NULL),

    ('cut_greens', 1, 'Sowing', NULL),
    ('cut_greens', 2, 'Germination', NULL),
    ('cut_greens', 3, 'Leaf growth', NULL),
    ('cut_greens', 4, 'First cut', NULL),
    ('cut_greens', 5, 'Repeat cuts', NULL),

    ('pods', 1, 'Sowing', NULL),
    ('pods', 2, 'Germination', NULL),
    ('pods', 3, 'Plant growth', NULL),
    ('pods', 4, 'Flowering', NULL),
    ('pods', 5, 'Pod setting', NULL),
    ('pods', 6, 'Picking', NULL),
    ('pods', 7, 'Final harvest', NULL),

    ('short_fruiting_cereal', 1, 'Planting', NULL),
    ('short_fruiting_cereal', 2, 'Establishment', NULL),
    ('short_fruiting_cereal', 3, 'Flowering', NULL),
    ('short_fruiting_cereal', 4, 'Fruit setting', NULL),
    ('short_fruiting_cereal', 5, 'Ripening', NULL),
    ('short_fruiting_cereal', 6, 'Harvest', NULL),

    ('perennial_tree', 1, 'Planting', NULL),
    ('perennial_tree', 2, 'Young growth', NULL),
    ('perennial_tree', 3, 'Flowering', NULL),
    ('perennial_tree', 4, 'Fruit/berry setting', NULL),
    ('perennial_tree', 5, 'Ripening', NULL),
    ('perennial_tree', 6, 'Harvest', NULL),

    ('standard', 1, 'Seeding', NULL),
    ('standard', 2, 'Germination', NULL),
    ('standard', 3, 'Vegetative', NULL),
    ('standard', 4, 'Flowering', NULL),
    ('standard', 5, 'Fruit setting', NULL),
    ('standard', 6, 'Ripening', NULL),
    ('standard', 7, 'Harvest', NULL)
ON CONFLICT DO NOTHING;

ALTER TABLE crop_milestone_templates
    ADD COLUMN stage_name_ta text;
ALTER TABLE farm_crop_milestones
    ADD COLUMN stage_name_ta text;
ALTER TABLE crop_master
    ADD COLUMN growth_pattern_key text REFERENCES crop_growth_patterns (key) ON DELETE SET NULL;

COMMENT ON COLUMN crop_milestone_templates.stage_name_ta IS
    'BR-264: Tamil stage name, copied to farm_crop_milestones at initialisation. NULL when none.';
COMMENT ON COLUMN farm_crop_milestones.stage_name_ta IS
    'BR-264: Tamil stage name copied from the template at initialisation (like stage_name).';
COMMENT ON COLUMN crop_master.growth_pattern_key IS
    'BR-264: growth pattern the admin last picked (display/prefill only; the crop template rows are the truth).';

-- +migrate Down
ALTER TABLE crop_master
    DROP COLUMN IF EXISTS growth_pattern_key;
ALTER TABLE farm_crop_milestones
    DROP COLUMN IF EXISTS stage_name_ta;
ALTER TABLE crop_milestone_templates
    DROP COLUMN IF EXISTS stage_name_ta;
DROP TABLE IF EXISTS crop_growth_pattern_stages;
DROP TABLE IF EXISTS crop_growth_patterns;
