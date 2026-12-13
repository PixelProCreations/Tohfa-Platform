-- +migrate Up
ALTER TABLE farmers ADD COLUMN farming_type text;

COMMENT ON COLUMN farmers.farming_type IS
    'Type of farming the applicant chose at registration (e.g. Natural, Organic, Bio-dynamic, Others). Carried from step2_farm_details.typeOfFarming on approval.';

-- +migrate Down
ALTER TABLE farmers DROP COLUMN IF EXISTS farming_type;
