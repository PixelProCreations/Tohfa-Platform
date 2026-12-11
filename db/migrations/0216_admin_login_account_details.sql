-- =============================================================================
-- 0216_admin_login_account_details.sql
-- BR-253: the extra details of an admin LOGIN account, collected by the Super Admin mobile
-- "Create account" form in its "Application login" mode and sent with
-- POST /admin/accounts and POST /admin/sub-warehouse-admins.
--
--   * admin_profiles (one row per admin login, 0002) gains four nullable columns: alternate mobile,
--     ID proof type, name printed on the ID, and ONE emergency contact number. All are PII: the API
--     returns them only in the create response and the detail read (GET /admin/accounts/{id}),
--     never in a list, and never copies a value into an audit image (field NAMES only).
--   * There is deliberately NO government ID NUMBER column: no rule permits storing an admin's ID
--     number (BR-33 covers farmer Aadhaar only; BR-252 item 2 drew the same line for staff). Open
--     owner question, docs/rules.md Open contradictions #40.
--   * The login email needs no schema change: users.email exists and uq_users_email_live (0002)
--     already makes it unique case-insensitively among live users. The service stores it
--     lower-cased and maps the violation to 409 ADMIN_EMAIL_TAKEN.
-- =============================================================================

-- +migrate Up

ALTER TABLE admin_profiles
    ADD COLUMN alt_mobile              text CHECK (alt_mobile ~ '^\+[1-9][0-9]{7,14}$'),
    ADD COLUMN id_proof_type           text CHECK (id_proof_type IN ('AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT')),
    ADD COLUMN id_proof_name           text CHECK (btrim(id_proof_name) <> '' AND char_length(id_proof_name) <= 120),
    ADD COLUMN emergency_contact_phone text CHECK (emergency_contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
    ADD CONSTRAINT admin_profiles_id_proof_name_needs_type_chk
        CHECK (id_proof_name IS NULL OR id_proof_type IS NOT NULL);

COMMENT ON COLUMN admin_profiles.alt_mobile IS
    'BR-253. E.164, differs from users.mobile (checked by the service). PII: never logged, never in an audit image.';
COMMENT ON COLUMN admin_profiles.id_proof_type IS
    'BR-253. The kind of ID shown. No ID NUMBER is stored anywhere for an admin (owner question).';
COMMENT ON COLUMN admin_profiles.id_proof_name IS
    'BR-253. The name printed on the ID. PII.';
COMMENT ON COLUMN admin_profiles.emergency_contact_phone IS
    'BR-253. One E.164 emergency contact number; no name, relationship or address is kept for a login account.';

-- +migrate Down

ALTER TABLE admin_profiles
    DROP CONSTRAINT IF EXISTS admin_profiles_id_proof_name_needs_type_chk,
    DROP COLUMN IF EXISTS emergency_contact_phone,
    DROP COLUMN IF EXISTS id_proof_name,
    DROP COLUMN IF EXISTS id_proof_type,
    DROP COLUMN IF EXISTS alt_mobile;
