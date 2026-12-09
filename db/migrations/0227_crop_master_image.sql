-- =============================================================================
-- 0227_crop_master_image.sql
-- BR-263: a crop type has ONE image, uploaded by an admin (upload purpose CROP_IMAGE) and served
-- to every role as a short-lived signed URL.
--
-- crop_master.image_key  The storage key of the crop type's image (`crop_image/<uuid>.<ext>`),
--                        or NULL when the crop has none. Only the key is stored: the URL is
--                        signed per response (15-minute read URL), so the key itself never
--                        leaves the API. A crop-type image is generic (no farm, no farmer), so
--                        it may reach the customer catalog (BR-16 allow-list adds `imageUrl`).
--
-- Nullable, no default: every existing crop keeps working untouched and simply has no image.
-- Replacing or removing an image only rewrites this column; the old object stays in storage
-- (no synchronous delete -- an orphan sweep is a later job).
--
-- Number 0227: 0226 is reserved for PR #202's migration.
-- =============================================================================

-- +migrate Up
ALTER TABLE crop_master
    ADD COLUMN image_key text;

COMMENT ON COLUMN crop_master.image_key IS
    'BR-263: storage key of the crop type image (CROP_IMAGE upload). Served only as a signed URL, never raw.';

-- +migrate Down
ALTER TABLE crop_master
    DROP COLUMN IF EXISTS image_key;
