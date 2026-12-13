-- =============================================================================
-- 0231_diary_entry_activity_time.sql
-- BR-268 (D5): store optional local wall-clock time when a diary entry was
-- started/logged. Nullable, no default, no backfill so existing rows read null.
-- =============================================================================

-- +migrate Up
ALTER TABLE diary_entries
    ADD COLUMN activity_time time;

COMMENT ON COLUMN diary_entries.activity_time IS
    'BR-268 (D5): farmer''s local wall-clock time of day when the entry was logged (HH:MM), nullable, no default, no backfill.';

-- +migrate Down
ALTER TABLE diary_entries
    DROP COLUMN IF EXISTS activity_time;
