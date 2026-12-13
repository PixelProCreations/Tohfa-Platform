-- =============================================================================
-- 0224_diary_sub_activity_crops.sql
-- BR-258: a diary activity (diary_sub_activities row) may be linked to specific crop types.
--
-- A linked activity is offered to, and accepted for, ONLY a diary entry whose crop
-- (farm_crops.crop_id) is one of its linked crop_master rows. An activity with NO rows here
-- is available for ALL crops, so every existing activity keeps working unchanged and no
-- backfill is needed.
--
-- SHAPE: a join table, not a uuid[] column, for the same reasons as 0190 (learning content
-- crops): a foreign key per link, and an ordinary index scan for "activities of crop X".
--
-- ON DELETE:
--   * sub_activity_key -> CASCADE. A link has no meaning without its activity. Activities are
--     retired with is_active = false (BR-45), never deleted, so this only fires on a real
--     hard delete.
--   * crop_master_id -> bare (NO ACTION), like every other crop_master FK: crops are retired
--     with deleted_at / is_active, and a hard delete of a linked crop must fail loudly.
-- =============================================================================

-- +migrate Up
CREATE TABLE diary_sub_activity_crops (
    sub_activity_key text NOT NULL REFERENCES diary_sub_activities (key) ON DELETE CASCADE,
    crop_master_id   uuid NOT NULL REFERENCES crop_master (id),
    PRIMARY KEY (sub_activity_key, crop_master_id)
);

-- The PK covers "the crops of this activity"; this covers the reverse.
CREATE INDEX idx_diary_sub_activity_crops_crop ON diary_sub_activity_crops (crop_master_id);

COMMENT ON TABLE diary_sub_activity_crops IS
    'BR-258: crop types a diary activity is limited to. No rows for an activity = all crops.';

-- +migrate Down
DROP TABLE IF EXISTS diary_sub_activity_crops;
