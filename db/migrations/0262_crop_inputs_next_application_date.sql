-- =============================================================================
-- 0262_crop_inputs_next_application_date.sql
-- BR-311: a farmer may set a NEXT APPLICATION DATE on a crop input record. It is
-- farmer-set only: the server never creates or suggests a date (BR-38). The
-- database repeats the API rule that the date cannot precede the applied date.
-- =============================================================================

-- +migrate Up
ALTER TABLE crop_inputs
    ADD COLUMN IF NOT EXISTS next_application_date date;

ALTER TABLE crop_inputs DROP CONSTRAINT IF EXISTS crop_inputs_next_application_date_chk;
ALTER TABLE crop_inputs ADD CONSTRAINT crop_inputs_next_application_date_chk
    CHECK (next_application_date IS NULL OR next_application_date >= applied_on);

-- Serves nextDue=pending: the farmer's live dated rows in (date, id) order.
CREATE INDEX IF NOT EXISTS idx_crop_inputs_farmer_next_application
    ON crop_inputs (farmer_id, next_application_date, id)
    WHERE deleted_at IS NULL AND next_application_date IS NOT NULL;

COMMENT ON COLUMN crop_inputs.next_application_date IS
    'BR-311: farmer-set date of the next application of this input; NULL = no reminder. Never computed or suggested by the server (BR-38). Never before applied_on.';

-- +migrate Down
DROP INDEX IF EXISTS idx_crop_inputs_farmer_next_application;
ALTER TABLE crop_inputs
    DROP CONSTRAINT IF EXISTS crop_inputs_next_application_date_chk,
    DROP COLUMN IF EXISTS next_application_date;
