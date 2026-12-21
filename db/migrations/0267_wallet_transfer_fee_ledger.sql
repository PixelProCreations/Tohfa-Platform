-- =============================================================================
-- 0267_wallet_transfer_fee_ledger.sql
-- BR-327 (fee, owner decision Dec 2026): a wallet-transfer fee is a ledger row of its own.
--
-- Before: the sender's single TRANSFER_OUT row carried amount + fee, the recipient's TRANSFER_IN row
-- carried the amount, and the fee existed only inside the audit row, so the ledger alone could not
-- show where the difference went. Now one transfer posts, in ONE transaction:
--   sender    DEBIT  TRANSFER_OUT  amount
--   sender    DEBIT  TRANSFER_FEE  fee      (only when the fee is > 0)
--   recipient CREDIT TRANSFER_IN   amount
-- so the debits always equal the credits plus the fee row.
--
-- 1. wallet_txn_type gains TRANSFER_FEE. Nothing in this file USES the new value (a value added by
--    ALTER TYPE ... ADD VALUE cannot be used until the migrator's transaction commits; same reasoning
--    as 0029 and 0110).
-- 2. wallet_transfers.fee_txn_id links the transfer record to its fee ledger row (NULL = no fee, which
--    is every transfer made before this migration and every transfer at fee 0.00). wallet_transfers is
--    append-only (app_make_append_only): the column is set by the INSERT, never updated.
-- There is no platform/revenue wallet: the fee row is only the sender's debit. Where the fee is
-- credited is an open owner decision; no account is invented here.
-- =============================================================================

-- +migrate Up
ALTER TYPE wallet_txn_type ADD VALUE IF NOT EXISTS 'TRANSFER_FEE';

ALTER TABLE wallet_transfers
    ADD COLUMN IF NOT EXISTS fee_txn_id uuid UNIQUE REFERENCES wallet_transactions (id);

COMMENT ON COLUMN wallet_transfers.fee_txn_id IS
    'BR-327: the sender''s TRANSFER_FEE wallet_transactions row; NULL when no fee was charged (fee 0.00, or a transfer made before 0267).';

-- +migrate Down
-- The enum value cannot be removed in place (as 0015, 0029, 0110): TRANSFER_FEE stays in
-- wallet_txn_type after a rollback, and ledger rows that use it are append-only and never deleted
-- (BR-35). Only the link column is dropped.
ALTER TABLE wallet_transfers DROP COLUMN IF EXISTS fee_txn_id;
