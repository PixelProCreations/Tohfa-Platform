-- =============================================================================
-- 0233_diary_category_short_names.sql
-- BR-258 item 7: the 12 seeded diary activity categories get the SHORT display names of the
-- owner's design (farmer app diary New Entry Step 2 tiles), e.g. "Land Preparation" ->
-- "Land Prep". Owner request 2026-12-09.
--
-- Data only. Keys, icon_key, sort_order, is_active, name_ta and every sub-activity are left
-- untouched (the app and diaryActivityFields look categories up by KEY, never by name).
--
-- A row is renamed only WHILE its name still equals the old seeded long name: a name an admin
-- has already edited in the admin app (BR-45) is never overwritten. That condition also makes
-- the migration idempotent (a second run finds no row still carrying the long name).
-- Crop Care, Harvesting and Livestock keep their names, so they are not listed.
--
-- db/seed/001_reference.sql carries the same short names, so a fresh database and a re-seed
-- agree with this migration (the seed's ON CONFLICT ... DO UPDATE SET name would otherwise put
-- the long names back).
--
-- Down: restores the long name only on a row that still carries the short name (an admin edit
-- made after the Up is kept, the same way).
-- =============================================================================

-- +migrate Up
UPDATE diary_activity_categories AS c
   SET name = v.new_name
  FROM (VALUES
        ('land_prep',        'Land Preparation',        'Land Prep'),
        ('sowing_planting',  'Sowing / Planting',       'Sowing'),
        ('nutrient_mgmt',    'Nutrient Management',     'Nutrients'),
        ('water_mgmt',       'Water Management',        'Water Mgmt'),
        ('weed_mgmt',        'Weed Management',         'Weed Mgmt'),
        ('pest_mgmt',        'Pest Management',         'Pest Mgmt'),
        ('monitoring',       'Monitoring & Inspection', 'Monitoring'),
        ('post_harvest',     'Post-Harvest & Storage',  'Post-Harvest'),
        ('farm_maintenance', 'Farm Maintenance',        'Maintenance')
       ) AS v(key, old_name, new_name)
 WHERE c.key = v.key
   AND c.name = v.old_name;

-- +migrate Down
UPDATE diary_activity_categories AS c
   SET name = v.old_name
  FROM (VALUES
        ('land_prep',        'Land Preparation',        'Land Prep'),
        ('sowing_planting',  'Sowing / Planting',       'Sowing'),
        ('nutrient_mgmt',    'Nutrient Management',     'Nutrients'),
        ('water_mgmt',       'Water Management',        'Water Mgmt'),
        ('weed_mgmt',        'Weed Management',         'Weed Mgmt'),
        ('pest_mgmt',        'Pest Management',         'Pest Mgmt'),
        ('monitoring',       'Monitoring & Inspection', 'Monitoring'),
        ('post_harvest',     'Post-Harvest & Storage',  'Post-Harvest'),
        ('farm_maintenance', 'Farm Maintenance',        'Maintenance')
       ) AS v(key, old_name, new_name)
 WHERE c.key = v.key
   AND c.name = v.new_name;
