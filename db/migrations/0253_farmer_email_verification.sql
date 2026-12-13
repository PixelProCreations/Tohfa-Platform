-- +migrate Up
ALTER TABLE farmers
    ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

CREATE TABLE IF NOT EXISTS farmer_email_verifications (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    farmer_id     uuid        NOT NULL REFERENCES farmers (id) ON DELETE CASCADE,
    email         text        NOT NULL,
    code_hash     text        NOT NULL,
    attempts      smallint    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    max_attempts  smallint    NOT NULL CHECK (max_attempts > 0),
    expires_at    timestamptz NOT NULL,
    consumed_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_farmer_email_verifications_live
    ON farmer_email_verifications (farmer_id, created_at DESC)
    WHERE consumed_at IS NULL;

COMMENT ON TABLE farmer_email_verifications IS
    'One row per farmer email-verification OTP sent. Only SHA-256(code) is stored; attempts and TTL mirror system_config.';

-- +migrate Down
DROP TABLE IF EXISTS farmer_email_verifications;
ALTER TABLE farmers DROP COLUMN IF EXISTS email_verified_at;
