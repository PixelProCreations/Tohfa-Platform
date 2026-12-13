-- =============================================================================
-- 0220_invoice_type_credit_note.sql
-- BR-252: a credit note is an invoice of its own type, CREDIT_NOTE.
-- Own migration file because ALTER TYPE ... ADD VALUE cannot be used in the same transaction as
-- DDL referencing the new enum value (0221 adds the CHECKs that name it). Same pattern as 0203.
-- =============================================================================

-- +migrate Up
ALTER TYPE invoice_type ADD VALUE IF NOT EXISTS 'CREDIT_NOTE';

-- +migrate Down
-- PostgreSQL cannot remove an enum value in place (same pattern as 0200 / 0203).
-- 0221's Down deletes every CREDIT_NOTE row before this runs, so the value is simply unused.
SELECT 1;
