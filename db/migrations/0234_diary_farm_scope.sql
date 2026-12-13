-- =============================================================================
-- 0234_diary_farm_scope.sql
-- BR-271: two kinds of farm diary entry. A CROP entry is exactly what the diary always held (a
-- plot and a GROWING crop, BR-42b). A FARM entry is work that is not about any crop (fencing,
-- equipment repair, feeding or milking livestock): it has NO crop and MAY name a plot as its
-- location. Owner decision 2026-12-09.
--
-- diary_activity_categories.applies_to  'CROP' | 'FARM', NOT NULL DEFAULT 'CROP'. The category
--     decides which kind of entry its activities make. Every existing category stays CROP except
--     the two seeded non-crop ones, farm_maintenance and livestock, which become FARM. The UPDATE
--     touches a row only while it still carries the default, so it is safe to re-read; keys are
--     the lookup (names are admin-editable display data, BR-258 item 7).
--
-- diary_entries.plot_id / farm_crop_id  become NULLABLE. An entry is a FARM entry iff
--     farm_crop_id IS NULL. The CHECK keeps the old guarantee for crop entries: a crop entry
--     always has its plot. The foreign keys and the plain btree indexes on both columns are kept
--     unchanged (a NULL simply matches nothing, which is what every per-crop / per-plot read
--     wants). No view, function or trigger reads these columns (checked against 0233's schema:
--     the only diary_entries trigger is the generic updated_at touch).
--
-- Existing rows: all are CROP entries (both columns are filled); nothing is backfilled or changed.
-- An existing entry filed under farm_maintenance keeps its crop and stays a CROP entry: the API
-- derives an entry's kind from farm_crop_id, never from its category.
--
-- db/seed/001_reference.sql inserts farm_maintenance and livestock with applies_to 'FARM', so a
-- fresh database (migrations, then the seed) agrees with this migration.
--
-- Down: refuses (raises) while any FARM entry exists, because restoring NOT NULL would otherwise
-- need those rows deleted or invented crops; it never deletes data. With no FARM entry it drops
-- the CHECK, restores NOT NULL and drops applies_to.
-- =============================================================================

-- +migrate Up
ALTER TABLE diary_activity_categories
    ADD COLUMN applies_to text NOT NULL DEFAULT 'CROP'
        CONSTRAINT diary_activity_categories_applies_to_check CHECK (applies_to IN ('CROP', 'FARM'));

UPDATE diary_activity_categories
   SET applies_to = 'FARM'
 WHERE key IN ('farm_maintenance', 'livestock')
   AND applies_to = 'CROP';

COMMENT ON COLUMN diary_activity_categories.applies_to IS
    'BR-271: CROP = its activities are logged against a plot and a GROWING crop (BR-42b); '
    'FARM = farm-level work with no crop (plot optional). Admin-managed (BR-45).';

ALTER TABLE diary_entries
    ALTER COLUMN plot_id DROP NOT NULL,
    ALTER COLUMN farm_crop_id DROP NOT NULL;

ALTER TABLE diary_entries
    ADD CONSTRAINT diary_entries_crop_entry_has_plot CHECK (farm_crop_id IS NULL OR plot_id IS NOT NULL);

COMMENT ON COLUMN diary_entries.farm_crop_id IS
    'BR-271: the GROWING crop a CROP entry belongs to; NULL marks a FARM entry (work not about any crop).';
COMMENT ON COLUMN diary_entries.plot_id IS
    'The field the activity happened on. Always set for a CROP entry (CHECK diary_entries_crop_entry_has_plot); '
    'optional for a FARM entry (BR-271).';

-- +migrate Down
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM diary_entries WHERE farm_crop_id IS NULL) THEN
        RAISE EXCEPTION '0234 down: FARM diary entries (farm_crop_id IS NULL) exist; they cannot be made crop entries. Remove or migrate them first.';
    END IF;
END
$$;

ALTER TABLE diary_entries DROP CONSTRAINT IF EXISTS diary_entries_crop_entry_has_plot;

ALTER TABLE diary_entries
    ALTER COLUMN farm_crop_id SET NOT NULL,
    ALTER COLUMN plot_id SET NOT NULL;

COMMENT ON COLUMN diary_entries.farm_crop_id IS NULL;
COMMENT ON COLUMN diary_entries.plot_id IS NULL;

ALTER TABLE diary_activity_categories DROP COLUMN IF EXISTS applies_to;
