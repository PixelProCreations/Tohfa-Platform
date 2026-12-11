-- =============================================================================
-- 0217_admin_login_id_proof_number.sql
-- BR-253 (user decision 2026-12-09): an admin LOGIN account records its ID proof NUMBER instead of
-- the name printed on the ID.
--
--   * Only the LAST 4 characters are stored, exactly as BR-33 (farmer Aadhaar: aadhaar_last4) and
--     BR-53 (bank account: account_number_last4, no token) do. The API accepts the full number,
--     validates it by type, keeps the last 4 and discards the rest: the full number is never written
--     to the database, a log, an audit row or a response. Storing the full number (encrypted or
--     tokenised) is an open owner decision, docs/rules.md Open contradictions #40.
--   * A last 4 needs its type (table CHECK, as the service's 422).
--   * id_proof_name (0216) is dropped with its CHECK: the user asked for it to be removed, and it
--     only ever held the name printed on the ID of an admin created since 0216.
-- =============================================================================

-- +migrate Up

ALTER TABLE admin_profiles
    DROP CONSTRAINT IF EXISTS admin_profiles_id_proof_name_needs_type_chk,
    DROP COLUMN IF EXISTS id_proof_name,
    ADD COLUMN id_proof_number_last4 text CHECK (id_proof_number_last4 ~ '^[A-Z0-9]{4}$'),
    ADD CONSTRAINT admin_profiles_id_proof_last4_needs_type_chk
        CHECK (id_proof_number_last4 IS NULL OR id_proof_type IS NOT NULL);

COMMENT ON COLUMN admin_profiles.id_proof_number_last4 IS
    'BR-253. The last 4 characters of the ID proof number (normalised: no spaces or hyphens, upper case). '
    'The full number is never stored (as BR-33 / BR-53). PII: detail read only, never in an audit image.';

-- +migrate Down

ALTER TABLE admin_profiles
    DROP CONSTRAINT IF EXISTS admin_profiles_id_proof_last4_needs_type_chk,
    DROP COLUMN IF EXISTS id_proof_number_last4,
    ADD COLUMN id_proof_name text CHECK (btrim(id_proof_name) <> '' AND char_length(id_proof_name) <= 120),
    ADD CONSTRAINT admin_profiles_id_proof_name_needs_type_chk
        CHECK (id_proof_name IS NULL OR id_proof_type IS NOT NULL);

COMMENT ON COLUMN admin_profiles.id_proof_name IS
    'BR-253. The name printed on the ID. PII.';
