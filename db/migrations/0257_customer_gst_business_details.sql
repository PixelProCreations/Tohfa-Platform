-- =============================================================================
-- 0257_customer_gst_business_details.sql
-- BR-312 (owner design 2026-12-16, "GST & Business" / "Edit GST & Business
-- Details"): business contact and GST registration details on the customer,
-- and a pointer to the customer's billing address.
--
-- The billing address is NOT a new table: it stays a customer_addresses row
-- (how POST /admin/customers already stores `businessAddress`); this only adds
-- customers.billing_address_id so the row can be found again. No backfill
-- (UNCONFIRMED default (c) in BR-312): existing business customers show "No
-- billing address recorded" until an admin records one.
--
-- gst_verified is untouched: kept for compatibility, never set by the app.
-- Additive and re-runnable (IF NOT EXISTS).
-- =============================================================================

-- +migrate Up

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS contact_person text
        CONSTRAINT customers_contact_person_len_chk
        CHECK (contact_person IS NULL OR char_length(contact_person) BETWEEN 1 AND 100),
    ADD COLUMN IF NOT EXISTS business_phone text
        CONSTRAINT customers_business_phone_format_chk
        CHECK (business_phone IS NULL OR business_phone ~ '^\+?[0-9]{10,15}$'),
    ADD COLUMN IF NOT EXISTS business_email text
        CONSTRAINT customers_business_email_format_chk
        CHECK (business_email IS NULL OR (char_length(business_email) <= 254 AND business_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
    ADD COLUMN IF NOT EXISTS registered_business_name text
        CONSTRAINT customers_registered_business_name_len_chk
        CHECK (registered_business_name IS NULL OR char_length(registered_business_name) BETWEEN 1 AND 200),
    ADD COLUMN IF NOT EXISTS gst_registered_address text
        CONSTRAINT customers_gst_registered_address_len_chk
        CHECK (gst_registered_address IS NULL OR char_length(gst_registered_address) BETWEEN 1 AND 500),
    ADD COLUMN IF NOT EXISTS billing_address_id uuid
        CONSTRAINT customers_billing_address_id_fkey REFERENCES customer_addresses (id);

CREATE INDEX IF NOT EXISTS idx_customers_billing_address_id ON customers (billing_address_id);

COMMENT ON COLUMN customers.business_phone IS
    'BR-312: business phone (personal data: never written to audit_log or logs; masked for own-scope admins).';
COMMENT ON COLUMN customers.business_email IS
    'BR-312: business e-mail (personal data: never written to audit_log or logs; masked for own-scope admins).';
COMMENT ON COLUMN customers.billing_address_id IS
    'BR-312: the customer_addresses row used as the business billing address (B2B/HORECA). Never the default (delivery) address.';

-- +migrate Down

DROP INDEX IF EXISTS idx_customers_billing_address_id;
ALTER TABLE customers
    DROP COLUMN IF EXISTS billing_address_id,
    DROP COLUMN IF EXISTS gst_registered_address,
    DROP COLUMN IF EXISTS registered_business_name,
    DROP COLUMN IF EXISTS business_email,
    DROP COLUMN IF EXISTS business_phone,
    DROP COLUMN IF EXISTS contact_person;
