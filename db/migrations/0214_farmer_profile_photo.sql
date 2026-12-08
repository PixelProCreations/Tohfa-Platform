-- =============================================================================
-- 0214_farmer_profile_photo.sql
-- BR-248: a farmer's own profile photo.
-- Stores the storage key of the farmer's PROFILE_PHOTO upload (the same shape as
-- customers.photo_key, 0090). The key is never returned to any client: the
-- farmer's own GET/PATCH /farmers/me carry a short-lived signed read URL instead,
-- and no customer-facing serializer selects this column (BR-16).
-- =============================================================================

-- +migrate Up
ALTER TABLE farmers
    ADD COLUMN photo_key text;

COMMENT ON COLUMN farmers.photo_key IS
    'BR-248: storage key of the farmer''s own PROFILE_PHOTO upload (EXIF/GPS stripped). Private: served only to the farmer as a short-lived signed URL; never in a customer response (BR-16).';

-- +migrate Down
ALTER TABLE farmers
    DROP COLUMN IF EXISTS photo_key;
