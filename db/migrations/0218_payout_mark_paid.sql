-- =============================================================================
-- 0218_payout_mark_paid.sql
-- BR-250: an admin records that an APPROVED payout was paid by the bank.
--
-- `paid_at` already exists (0007). What is missing is the bank's reference for
-- the transfer (UTR / transaction id) and who recorded it. `gateway_payout_id`
-- is not reused: it is the payment gateway's id, read by the settlement poll
-- (BR-246), and a manually entered UTR is a different fact.
--
-- The pair CHECK keeps a reference from ever existing without the admin who
-- entered it (and vice versa). A gateway-settled payout (poll job) is PAID with
-- both NULL, so the CHECK does not tie them to the PAID status.
-- =============================================================================

-- +migrate Up
ALTER TABLE payouts
  ADD COLUMN IF NOT EXISTS bank_reference text,
  ADD COLUMN IF NOT EXISTS paid_by        uuid REFERENCES users (id);

ALTER TABLE payouts DROP CONSTRAINT IF EXISTS payouts_bank_reference_pair_chk;
ALTER TABLE payouts ADD CONSTRAINT payouts_bank_reference_pair_chk
  CHECK ((bank_reference IS NULL) = (paid_by IS NULL)
         AND (bank_reference IS NULL OR (length(btrim(bank_reference)) > 0 AND paid_at IS NOT NULL)));

COMMENT ON COLUMN payouts.bank_reference IS
  'BR-250: bank transfer reference (UTR) entered by the admin who marked the payout PAID.';
COMMENT ON COLUMN payouts.paid_by IS
  'BR-250: the admin who marked the payout PAID. NULL for a gateway-settled payout.';

-- +migrate Down
ALTER TABLE payouts DROP CONSTRAINT IF EXISTS payouts_bank_reference_pair_chk;
ALTER TABLE payouts
  DROP COLUMN IF EXISTS paid_by,
  DROP COLUMN IF EXISTS bank_reference;
