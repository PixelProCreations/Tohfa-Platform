-- =============================================================================
-- 0245_growth_pattern_perennial.sql
-- BR-290 item 1 (owner request 2026-12-10, TOHFA Calendar crop by crop): the farmer crop master
-- tells the calendar whether a crop is perennial, as one derived boolean. A perennial crop's
-- season_months are its HARVEST season (coffee, pepper, orange are picked Nov-Feb), not its
-- sowing months, so the calendar must not advise "sow coffee in November".
--
-- crop_growth_patterns.is_perennial
--     Whether the pattern is a perennial / tree crop. DATA, not a code constant, so an admin
--     field can set it later without a deploy. Only 'perennial_tree' is perennial today. The
--     farmer response exposes the derived boolean (COALESCE(gp.is_perennial, false) through the
--     crop's growth_pattern_key), never the admin-only pattern key itself (BR-257).
--
-- Idempotent: ADD COLUMN IF NOT EXISTS, and the UPDATE only sets what it would set again.
-- Number 0245: reserved for brief 19 (0240 is Market & Pricing; 0241-0244 are not used).
-- =============================================================================

-- +migrate Up
ALTER TABLE crop_growth_patterns
    ADD COLUMN IF NOT EXISTS is_perennial boolean NOT NULL DEFAULT false;

UPDATE crop_growth_patterns
   SET is_perennial = true
 WHERE key = 'perennial_tree'
   AND is_perennial = false;

COMMENT ON COLUMN crop_growth_patterns.is_perennial IS
    'BR-290: the pattern is a perennial / tree crop; its crops'' season_months are a harvest season, not sowing months.';

-- +migrate Down
ALTER TABLE crop_growth_patterns
    DROP COLUMN IF EXISTS is_perennial;
