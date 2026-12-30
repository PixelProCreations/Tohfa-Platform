-- =============================================================================
-- 0275_one_wallet_per_person.sql
-- BR-339 (owner decision 2026-12-30): a person who is a farmer and a customer (BR-135) has ONE
-- wallet. A shared wallet is one row carrying both customer_id and farmer_id, with owner_type
-- CUSTOMER, so every query keyed on the customer keeps finding it unchanged.
--
--   1. The owner checks allow a CUSTOMER wallet to name the same person's farmer row too.
--   2. wallets.merged_into_wallet_id: a farmer wallet emptied into the shared one. The row and its
--      ledger stay (append-only); only its owner lookup moves to the shared wallet.
--   3. Existing people with both sides are joined. Money moves only as a pair of ledger entries.
--   4. A trigger refuses a second wallet for one person.
-- =============================================================================

-- +migrate Up
ALTER TABLE wallets DROP CONSTRAINT IF EXISTS wallets_exactly_one_owner_chk;
ALTER TABLE wallets DROP CONSTRAINT IF EXISTS wallets_owner_type_matches_chk;
ALTER TABLE wallets ADD CONSTRAINT wallets_owner_type_matches_chk CHECK (
    (owner_type = 'CUSTOMER' AND customer_id IS NOT NULL)
    OR (owner_type = 'FARMER' AND farmer_id IS NOT NULL AND customer_id IS NULL)
);

ALTER TABLE wallets ADD COLUMN merged_into_wallet_id uuid NULL REFERENCES wallets (id);
ALTER TABLE wallets ADD CONSTRAINT wallets_merged_is_closed_chk CHECK (
    merged_into_wallet_id IS NULL OR (status = 'CLOSED' AND balance = 0 AND owner_type = 'FARMER')
);
COMMENT ON COLUMN wallets.merged_into_wallet_id IS
    'BR-339: set on a farmer wallet whose balance was moved into the same person''s shared wallet. Kept for its ledger; never used again.';

DROP INDEX uq_wallets_farmer;
CREATE UNIQUE INDEX uq_wallets_farmer ON wallets (farmer_id)
    WHERE farmer_id IS NOT NULL AND merged_into_wallet_id IS NULL;

DO $share$
DECLARE
    p record;
BEGIN
    FOR p IN
        SELECT c.id AS customer_id, f.id AS farmer_id,
               cw.id AS customer_wallet, cw.status AS customer_status,
               fw.id AS farmer_wallet, fw.status AS farmer_status, fw.balance AS farmer_balance
          FROM customers c
          JOIN farmers f ON f.user_id = c.user_id AND f.deleted_at IS NULL
          LEFT JOIN wallets cw ON cw.customer_id = c.id
          LEFT JOIN wallets fw ON fw.farmer_id = f.id AND fw.merged_into_wallet_id IS NULL
         WHERE c.deleted_at IS NULL
           AND (cw.id IS NOT NULL OR fw.id IS NOT NULL)
           AND cw.id IS DISTINCT FROM fw.id
    LOOP
        IF p.customer_wallet IS NULL THEN
            UPDATE wallets SET customer_id = p.customer_id, owner_type = 'CUSTOMER' WHERE id = p.farmer_wallet;
        ELSIF p.farmer_wallet IS NULL THEN
            UPDATE wallets SET farmer_id = p.farmer_id WHERE id = p.customer_wallet;
        ELSIF p.customer_status <> 'ACTIVE' OR p.farmer_status <> 'ACTIVE' THEN
            -- A frozen or closed wallet is an admin's decision; joining it would undo or spread it.
            RAISE NOTICE 'BR-339: wallets % and % left separate (not both ACTIVE)', p.customer_wallet, p.farmer_wallet;
        ELSE
            IF p.farmer_balance > 0 THEN
                INSERT INTO wallet_transactions
                    (wallet_id, idempotency_key, direction, type, amount, balance_after, ref_type, ref_id, remarks)
                VALUES
                    (p.farmer_wallet, 'br339-out:' || p.farmer_wallet, 'DEBIT', 'ADJUSTMENT', p.farmer_balance, 0,
                     'wallet_merge', p.customer_wallet, 'Moved to your shared TOHFA wallet'),
                    (p.customer_wallet, 'br339-in:' || p.farmer_wallet, 'CREDIT', 'ADJUSTMENT', p.farmer_balance, 0,
                     'wallet_merge', p.farmer_wallet, 'Moved from your farmer wallet');
            END IF;
            UPDATE wallets SET status = 'CLOSED', merged_into_wallet_id = p.customer_wallet WHERE id = p.farmer_wallet;
            UPDATE wallets SET farmer_id = p.farmer_id WHERE id = p.customer_wallet;
        END IF;
    END LOOP;
END
$share$;

CREATE FUNCTION app_wallets_one_per_person() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
    IF NEW.merged_into_wallet_id IS NULL AND EXISTS (
        SELECT 1
          FROM customers c
          JOIN farmers f ON f.user_id = c.user_id AND f.deleted_at IS NULL
          JOIN wallets w ON (w.customer_id = c.id OR w.farmer_id = f.id) AND w.merged_into_wallet_id IS NULL
         WHERE c.deleted_at IS NULL AND (c.id = NEW.customer_id OR f.id = NEW.farmer_id)
           -- The same column is the unique indexes' job (and ON CONFLICT relies on them).
           AND NOT (w.customer_id IS NOT DISTINCT FROM NEW.customer_id AND NEW.customer_id IS NOT NULL)
           AND NOT (w.farmer_id IS NOT DISTINCT FROM NEW.farmer_id AND NEW.farmer_id IS NOT NULL)
    ) THEN
        RAISE EXCEPTION 'BR-339: this person already has a wallet; share it instead of opening another'
            USING ERRCODE = '23514', HINT = 'code: WALLET_ALREADY_SHARED';
    END IF;
    RETURN NEW;
END
$fn$;
CREATE TRIGGER trg_wallets_one_per_person BEFORE INSERT ON wallets
    FOR EACH ROW EXECUTE FUNCTION app_wallets_one_per_person();

-- +migrate Down
-- Sharing ends, money stays where the ledger says it is (the customer wallet). A merged farmer
-- wallet reopens empty.
DROP TRIGGER IF EXISTS trg_wallets_one_per_person ON wallets;
DROP FUNCTION IF EXISTS app_wallets_one_per_person();
UPDATE wallets SET farmer_id = NULL WHERE customer_id IS NOT NULL AND farmer_id IS NOT NULL;
DROP INDEX uq_wallets_farmer;
ALTER TABLE wallets DROP CONSTRAINT wallets_merged_is_closed_chk;
UPDATE wallets SET status = 'ACTIVE' WHERE merged_into_wallet_id IS NOT NULL;
ALTER TABLE wallets DROP COLUMN merged_into_wallet_id;
CREATE UNIQUE INDEX uq_wallets_farmer ON wallets (farmer_id) WHERE farmer_id IS NOT NULL;
ALTER TABLE wallets DROP CONSTRAINT wallets_owner_type_matches_chk;
ALTER TABLE wallets ADD CONSTRAINT wallets_owner_type_matches_chk CHECK (
    (owner_type = 'CUSTOMER' AND customer_id IS NOT NULL) OR (owner_type = 'FARMER' AND farmer_id IS NOT NULL)
);
ALTER TABLE wallets ADD CONSTRAINT wallets_exactly_one_owner_chk CHECK (num_nonnulls(customer_id, farmer_id) = 1);
