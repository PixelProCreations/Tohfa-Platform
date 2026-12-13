-- =============================================================================
-- 0246_warehouse_staff_profile_details.sql
-- BR-295: warehouse staff personal, contact, employment, bank and emergency details.
--
-- The Super Admin "Create account" form for warehouse staff collects these fields; before this
-- migration only name, designation, phone, joined date, warehouse and status were stored.
--
--   * warehouse_staff: nullable personal / contact / employment columns. Every one is PII or HR
--     data: the API returns them only in the detail read (GET /admin/warehouse-staff/{id}), never in
--     the list, and never copies a value into an audit image (field NAMES only).
--     There is deliberately NO government ID NUMBER column: no rule covers storing a staff
--     member's ID number (BR-33 covers farmer Aadhaar only). Only the TYPE and the name printed
--     on the ID are kept. Open owner question, docs/rules.md Open contradictions #39.
--   * employee_id: unique case-insensitively among ACTIVE rows across all warehouses (partial
--     unique index); a deactivated holder frees the id. The service maps a violation to 409
--     STAFF_EMPLOYEE_ID_TAKEN.
--   * warehouse_staff_bank_accounts: following the farmer bank-account rule (BR-53: only the last
--     4 digits are kept), the create path stores account_number_last4 and writes account_number
--     NULL, so NOT NULL is dropped. The older follow-up route (POST/PUT .../bank-account, 0096)
--     still stores the number it is sent; its tests assert that, so it is left as is and flagged.
--     Existing rows are back-filled with their last 4 digits so the detail read never needs the
--     full number.
--   * warehouse_staff_emergency_contacts: alternate mobile and address.
-- =============================================================================

-- +migrate Up

-- Re-runnable on purpose: this file was renumbered (it was 0215_warehouse_staff_profile_details). A database that applied the old
-- name records a different schema_migrations key and runs this file again, so every statement
-- here is a no-op when its object already exists.

ALTER TABLE warehouse_staff
    ADD COLUMN IF NOT EXISTS date_of_birth      date CHECK (date_of_birth >= DATE '1900-01-01'),
    ADD COLUMN IF NOT EXISTS gender             text CHECK (gender IN ('MALE', 'FEMALE', 'OTHER')),
    ADD COLUMN IF NOT EXISTS marital_status     text CHECK (marital_status IN ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED')),
    ADD COLUMN IF NOT EXISTS guardian_name      text CHECK (btrim(guardian_name) <> '' AND char_length(guardian_name) <= 120),
    ADD COLUMN IF NOT EXISTS nationality        text CHECK (btrim(nationality) <> '' AND char_length(nationality) <= 60),
    ADD COLUMN IF NOT EXISTS preferred_language text CHECK (preferred_language IN ('en', 'ta')),
    ADD COLUMN IF NOT EXISTS blood_group        text CHECK (blood_group IN ('A_POS', 'A_NEG', 'B_POS', 'B_NEG', 'AB_POS', 'AB_NEG', 'O_POS', 'O_NEG')),
    ADD COLUMN IF NOT EXISTS alt_phone          text CHECK (alt_phone ~ '^\+?[0-9]{10,15}$'),
    ADD COLUMN IF NOT EXISTS email              text CHECK (char_length(email) <= 254 AND email = lower(email) AND email ~ '^[^@\s]+@[^@\s]+$'),
    ADD COLUMN IF NOT EXISTS address_line       text CHECK (btrim(address_line) <> '' AND char_length(address_line) <= 300),
    ADD COLUMN IF NOT EXISTS state              text CHECK (btrim(state) <> '' AND char_length(state) <= 80),
    ADD COLUMN IF NOT EXISTS district           text CHECK (btrim(district) <> '' AND char_length(district) <= 80),
    ADD COLUMN IF NOT EXISTS city               text CHECK (btrim(city) <> '' AND char_length(city) <= 80),
    ADD COLUMN IF NOT EXISTS pin_code           text CHECK (pin_code ~ '^[1-9][0-9]{5}$'),
    ADD COLUMN IF NOT EXISTS id_proof_type      text CHECK (id_proof_type IN ('AADHAAR', 'PAN', 'DRIVING_LICENSE', 'VOTER_ID', 'PASSPORT')),
    ADD COLUMN IF NOT EXISTS id_proof_name      text CHECK (btrim(id_proof_name) <> '' AND char_length(id_proof_name) <= 120),
    ADD COLUMN IF NOT EXISTS employee_id        text CHECK (employee_id ~ '^[A-Za-z0-9][A-Za-z0-9/_-]{0,29}$'),
    ADD COLUMN IF NOT EXISTS employment_type    text CHECK (employment_type IN ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'TEMPORARY')),
    ADD COLUMN IF NOT EXISTS department         text CHECK (btrim(department) <> '' AND char_length(department) <= 80);

CREATE UNIQUE INDEX IF NOT EXISTS uq_warehouse_staff_employee_id_active
    ON warehouse_staff (lower(employee_id))
    WHERE employee_id IS NOT NULL AND status = 'ACTIVE';

COMMENT ON COLUMN warehouse_staff.date_of_birth IS
    'BR-295. PII: detail read only, never logged, never in an audit image.';
COMMENT ON COLUMN warehouse_staff.email IS
    'BR-295. PII, stored lower-cased. Not unique (staff are not users and do not sign in).';
COMMENT ON COLUMN warehouse_staff.alt_phone IS
    'BR-295. PII like phone: never logged, never copied into an audit_log image.';
COMMENT ON COLUMN warehouse_staff.id_proof_type IS
    'BR-295. The kind of ID shown. No ID NUMBER is stored anywhere on this table (owner question).';
COMMENT ON COLUMN warehouse_staff.employee_id IS
    'BR-295. HR employee id. Unique case-insensitively among ACTIVE rows (uq_warehouse_staff_employee_id_active).';
COMMENT ON COLUMN warehouse_staff.department IS
    'BR-295. Free text: no department taxonomy is configured.';

ALTER TABLE warehouse_staff_bank_accounts
    ADD COLUMN IF NOT EXISTS account_number_last4 text CHECK (account_number_last4 ~ '^[0-9]{4}$'),
    ADD COLUMN IF NOT EXISTS account_type         text CHECK (account_type IN ('SAVINGS', 'CURRENT')),
    ALTER COLUMN account_number DROP NOT NULL;

UPDATE warehouse_staff_bank_accounts
   SET account_number_last4 = right(account_number, 4)
 WHERE account_number ~ '[0-9]{4}$'
   AND account_number_last4 IS NULL;

COMMENT ON COLUMN warehouse_staff_bank_accounts.account_number IS
    'NULL for accounts written by POST /admin/warehouse-staff (BR-295 keeps the last 4 digits only, as BR-53 does for farmers). The older follow-up route still writes the number it is sent: flagged for the owner.';
COMMENT ON COLUMN warehouse_staff_bank_accounts.account_number_last4 IS
    'BR-295: the only part of the account number any response carries.';

ALTER TABLE warehouse_staff_emergency_contacts
    ADD COLUMN IF NOT EXISTS alt_mobile text CHECK (alt_mobile ~ '^\+?[0-9]{10,15}$'),
    ADD COLUMN IF NOT EXISTS address    text CHECK (btrim(address) <> '' AND char_length(address) <= 300);

-- +migrate Down

ALTER TABLE warehouse_staff_emergency_contacts
    DROP COLUMN IF EXISTS address,
    DROP COLUMN IF EXISTS alt_mobile;

-- NOT NULL can only come back when no row was written by the last-4-only path; otherwise the
-- column stays nullable rather than the rollback deleting bank accounts.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM warehouse_staff_bank_accounts WHERE account_number IS NULL) THEN
        ALTER TABLE warehouse_staff_bank_accounts ALTER COLUMN account_number SET NOT NULL;
    ELSE
        RAISE NOTICE 'warehouse_staff_bank_accounts.account_number left nullable: rows hold only the last 4 digits';
    END IF;
END
$$;

ALTER TABLE warehouse_staff_bank_accounts
    DROP COLUMN IF EXISTS account_type,
    DROP COLUMN IF EXISTS account_number_last4;

DROP INDEX IF EXISTS uq_warehouse_staff_employee_id_active;

ALTER TABLE warehouse_staff
    DROP COLUMN IF EXISTS department,
    DROP COLUMN IF EXISTS employment_type,
    DROP COLUMN IF EXISTS employee_id,
    DROP COLUMN IF EXISTS id_proof_name,
    DROP COLUMN IF EXISTS id_proof_type,
    DROP COLUMN IF EXISTS pin_code,
    DROP COLUMN IF EXISTS city,
    DROP COLUMN IF EXISTS district,
    DROP COLUMN IF EXISTS state,
    DROP COLUMN IF EXISTS address_line,
    DROP COLUMN IF EXISTS email,
    DROP COLUMN IF EXISTS alt_phone,
    DROP COLUMN IF EXISTS blood_group,
    DROP COLUMN IF EXISTS preferred_language,
    DROP COLUMN IF EXISTS nationality,
    DROP COLUMN IF EXISTS guardian_name,
    DROP COLUMN IF EXISTS marital_status,
    DROP COLUMN IF EXISTS gender,
    DROP COLUMN IF EXISTS date_of_birth;
