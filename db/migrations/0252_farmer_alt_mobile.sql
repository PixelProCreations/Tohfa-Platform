-- +migrate Up
ALTER TABLE farmers
    ADD COLUMN IF NOT EXISTS alt_mobile text CHECK (alt_mobile IS NULL OR alt_mobile ~ '^\+[1-9][0-9]{7,14}$');

COMMENT ON COLUMN farmers.alt_mobile IS
    'Optional alternate contact number in E.164, editable by the farmer via PATCH /farmers/me.';

-- +migrate Down
ALTER TABLE farmers DROP COLUMN IF EXISTS alt_mobile;
