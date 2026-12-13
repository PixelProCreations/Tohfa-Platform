-- =============================================================================
-- 0249_warehouse_staff_id_proof_number.sql
-- BR-298 (owner/user request 2026-12-10): a warehouse staff record keeps the LAST 4 characters of
-- the staff member's ID proof number, exactly as BR-297 does for an admin login account (0248).
--
--   * The API accepts the full number, normalises it (spaces and hyphens removed, upper case),
--     validates it against id_proof_type (0246) and keeps the last 4 only: the full number is never
--     written to the database, a log, an audit row or a response (BR-33 / BR-53 / BR-297 pattern).
--   * A last 4 needs its type (table CHECK, as the service's 422).
--   * warehouse_staff_documents.document_number (0096, BR-167) is a separate, older sub-resource and
--     is not touched here.
-- =============================================================================

-- +migrate Up

-- Re-runnable on purpose: this file was renumbered (it was 0227_warehouse_staff_id_proof_number). A database that applied the old
-- name records a different schema_migrations key and runs this file again, so every statement
-- here is a no-op when its object already exists.

ALTER TABLE warehouse_staff
    ADD COLUMN IF NOT EXISTS id_proof_number_last4 text
        CONSTRAINT warehouse_staff_id_proof_number_last4_chk CHECK (id_proof_number_last4 ~ '^[A-Z0-9]{4}$');

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conname = 'warehouse_staff_id_proof_last4_needs_type_chk' AND conrelid = 'warehouse_staff'::regclass) THEN
        ALTER TABLE warehouse_staff ADD CONSTRAINT warehouse_staff_id_proof_last4_needs_type_chk
            CHECK (id_proof_number_last4 IS NULL OR id_proof_type IS NOT NULL);
    END IF;
END
$$;

COMMENT ON COLUMN warehouse_staff.id_proof_number_last4 IS
    'BR-298. The last 4 characters of the staff member''s ID proof number (normalised: no spaces or hyphens, upper case). '
    'The full number is never stored (as BR-33 / BR-53 / BR-297). PII: detail read only, never in an audit image.';

-- +migrate Down

ALTER TABLE warehouse_staff
    DROP CONSTRAINT IF EXISTS warehouse_staff_id_proof_last4_needs_type_chk,
    DROP COLUMN IF EXISTS id_proof_number_last4;
