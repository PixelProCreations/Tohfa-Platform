-- =============================================================================
-- 0261_weather_risk_notes_active.sql
-- BR-310: admins write weather risk notes (static advisories, BR-38: no
-- computed risk, no live weather feed). A note is retired with is_active =
-- false or by its valid_until passing; it is never deleted. The window check is
-- NOT VALID so a legacy row is not re-checked, but every new or edited row is.
-- =============================================================================

-- +migrate Up
ALTER TABLE weather_risk_notes
    ADD COLUMN IF NOT EXISTS is_active  boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS updated_by uuid REFERENCES users (id) ON DELETE SET NULL;

ALTER TABLE weather_risk_notes DROP CONSTRAINT IF EXISTS weather_risk_notes_window_chk;
ALTER TABLE weather_risk_notes ADD CONSTRAINT weather_risk_notes_window_chk
    CHECK (valid_from IS NULL OR valid_until IS NULL OR valid_from <= valid_until) NOT VALID;

COMMENT ON COLUMN weather_risk_notes.is_active IS
    'BR-310: false = retired by an admin. The farmer list shows active notes inside their validity window only.';

-- +migrate Down
ALTER TABLE weather_risk_notes
    DROP CONSTRAINT IF EXISTS weather_risk_notes_window_chk,
    DROP COLUMN IF EXISTS updated_by,
    DROP COLUMN IF EXISTS is_active;
