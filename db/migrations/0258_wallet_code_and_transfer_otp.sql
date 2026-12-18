-- =============================================================================
-- 0258_wallet_code_and_transfer_otp.sql
-- BR-316 (owner Figma designs 2026-12-17, "Send Money"): a public wallet ID, an OTP-confirmed
-- transfer and a configurable transfer fee.
--
-- 1. wallets.wallet_code: 'TOHFA' + 9 digits = 8 random digits + 1 Luhn check digit.
--    Random, not a sequence, so a wallet ID does not reveal how many wallets exist or let anyone
--    walk to the next customer's ID; the check digit lets the app and the API reject one mistyped
--    or two swapped digits before a lookup. Collisions are retried inside app_new_wallet_code()
--    and the UNIQUE index is the final guard. It is the column DEFAULT, so EVERY insert path
--    (wallet repo, customer OTP sign-in, admin customer create, seeds, tests) gets a code without
--    any application change. Existing wallets are backfilled one row per statement below.
-- 2. otp_verifications: purpose 'WALLET_TRANSFER' is allowed, and context_hash stores what a
--    transfer OTP was requested for (sender + recipient identifier + amount), so a stolen OTP
--    cannot move other money.
-- 3. system_config: wallet.transfer_otp_required (default true) and wallet_transfer.fee
--    (default "0.00").
--
-- Additive and re-runnable (IF NOT EXISTS / OR REPLACE / ON CONFLICT DO NOTHING). wallets.balance
-- is not touched: the backfill UPDATE sets wallet_code only. The one trigger on wallets
-- (trg_wallets_touch_updated_at) also sets updated_at = now() on each backfilled row.
-- =============================================================================

-- +migrate Up

-- Luhn check digit of a digit string (the digit to append so the whole string passes Luhn).
CREATE OR REPLACE FUNCTION app_luhn_check_digit(payload text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT ((10 - (SUM(
           CASE WHEN (length(payload) - i) % 2 = 0
                THEN CASE WHEN substr(payload, i, 1)::int * 2 > 9
                          THEN substr(payload, i, 1)::int * 2 - 9
                          ELSE substr(payload, i, 1)::int * 2 END
                ELSE substr(payload, i, 1)::int END) % 10)) % 10)::text
    FROM generate_series(1, length(payload)) AS i
$$;

-- A new, unused wallet code. gen_random_uuid() is the strong random source (pgcrypto not needed).
CREATE OR REPLACE FUNCTION app_new_wallet_code() RETURNS text
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  body  text;
  code  text;
  tries int := 0;
BEGIN
  LOOP
    tries := tries + 1;
    body := lpad(((('x' || substr(md5(gen_random_uuid()::text), 1, 15))::bit(60)::bigint) % 100000000)::text, 8, '0');
    code := 'TOHFA' || body || app_luhn_check_digit(body);
    EXIT WHEN NOT EXISTS (SELECT 1 FROM wallets WHERE wallet_code = code);
    IF tries >= 50 THEN
      RAISE EXCEPTION 'app_new_wallet_code: no free wallet code after % tries', tries;
    END IF;
  END LOOP;
  RETURN code;
END
$$;

ALTER TABLE wallets ADD COLUMN IF NOT EXISTS wallet_code text;

-- Before the backfill, so a (theoretical) duplicate fails loudly instead of being written.
CREATE UNIQUE INDEX IF NOT EXISTS uq_wallets_wallet_code ON wallets (wallet_code);

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM wallets WHERE wallet_code IS NULL ORDER BY created_at, id LOOP
    UPDATE wallets SET wallet_code = app_new_wallet_code() WHERE id = r.id;
  END LOOP;
END
$$;

ALTER TABLE wallets ALTER COLUMN wallet_code SET DEFAULT app_new_wallet_code();
ALTER TABLE wallets ALTER COLUMN wallet_code SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'wallets_wallet_code_format_chk') THEN
    ALTER TABLE wallets ADD CONSTRAINT wallets_wallet_code_format_chk CHECK (wallet_code ~ '^TOHFA[0-9]{9}$');
  END IF;
END
$$;

COMMENT ON COLUMN wallets.wallet_code IS
    'BR-316: public wallet ID shown to the owner and typed by a sender. TOHFA + 8 random digits + '
    'a Luhn check digit (app_new_wallet_code(), the column default). Never reused or changed.';

-- OTP purpose for the transfer confirmation.
ALTER TABLE otp_verifications DROP CONSTRAINT IF EXISTS otp_verifications_purpose_check;
ALTER TABLE otp_verifications ADD CONSTRAINT otp_verifications_purpose_check
    CHECK (purpose IN ('REGISTRATION', 'LOGIN', 'PASSWORD_RESET', 'MOBILE_CHANGE', 'DELIVERY', 'PICKUP',
                       'WALLET_TRANSFER'));

ALTER TABLE otp_verifications ADD COLUMN IF NOT EXISTS context_hash text;
COMMENT ON COLUMN otp_verifications.context_hash IS
    'BR-316: for a WALLET_TRANSFER OTP, sha256 of the sender, recipient identifier and amount it was '
    'requested for; the transfer is refused when it does not match. NULL for every other purpose.';

-- DO NOTHING, not DO UPDATE: re-running must never overwrite a value an admin has since changed.
INSERT INTO system_config (key, value, data_type, description) VALUES
    ('wallet.transfer_otp_required',
     'true'::jsonb, 'boolean',
     'BR-316: a customer-to-customer transfer needs an OTP sent to the sender''s registered mobile. Set false to switch the OTP step off.'),
    ('wallet_transfer.fee',
     '"0.00"'::jsonb, 'string',
     'BR-316: flat fee per customer-to-customer transfer, money string >= 0.00. The sender is debited amount + fee; the recipient receives the amount.')
ON CONFLICT (key) DO NOTHING;

-- +migrate Down

DELETE FROM system_config WHERE key IN ('wallet.transfer_otp_required', 'wallet_transfer.fee');

-- Transfer OTP challenges are short-lived; they must go before the old CHECK can come back.
DELETE FROM otp_verifications WHERE purpose = 'WALLET_TRANSFER';
ALTER TABLE otp_verifications DROP COLUMN IF EXISTS context_hash;
ALTER TABLE otp_verifications DROP CONSTRAINT IF EXISTS otp_verifications_purpose_check;
ALTER TABLE otp_verifications ADD CONSTRAINT otp_verifications_purpose_check
    CHECK (purpose IN ('REGISTRATION', 'LOGIN', 'PASSWORD_RESET', 'MOBILE_CHANGE', 'DELIVERY', 'PICKUP'));

ALTER TABLE wallets DROP CONSTRAINT IF EXISTS wallets_wallet_code_format_chk;
ALTER TABLE wallets ALTER COLUMN wallet_code DROP DEFAULT;
DROP INDEX IF EXISTS uq_wallets_wallet_code;
ALTER TABLE wallets DROP COLUMN IF EXISTS wallet_code;
DROP FUNCTION IF EXISTS app_new_wallet_code();
DROP FUNCTION IF EXISTS app_luhn_check_digit(text);
