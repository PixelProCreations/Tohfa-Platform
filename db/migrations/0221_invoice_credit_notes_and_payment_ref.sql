-- =============================================================================
-- 0221_invoice_credit_notes_and_payment_ref.sql
-- BR-251 (online checkout issues a SALE_RETAIL invoice) and BR-252 (credit notes).
--
-- invoices.original_invoice_id   the invoice a CREDIT_NOTE credits. Required for a credit note,
--                                forbidden on every other type (invoices_credit_note_shape_chk).
-- invoices.credit_reason         why: a CODE, never free text, because the invoice detail and PDF
--                                reach the customer and free text could carry a farm's name
--                                (BR-16). The admin's free-text note goes to audit_log only.
-- invoices.payment_wallet_txn_id the wallet ledger row that paid the invoice (BR-251: the checkout
--                                ORDER_DEBIT), or that refunded it for a credit note.
-- invoice_lines.unit             the unit of `qty` ('kg' for produce); NULL for a fee line.
-- invoice_number_counters        a CN series next to R/B/PF/PO/SUB: TOH/<fy>/CN/<seq>.
--
-- Amounts stay POSITIVE on a credit note (the 0007 CHECKs require >= 0); the CREDIT_NOTE type
-- carries the sign. The sum of an invoice's credit notes never exceeding its total is enforced
-- by invoicesService.issueCreditNote under a row lock on the original, not here.
-- =============================================================================

-- +migrate Up
ALTER TABLE invoices
    ADD COLUMN original_invoice_id   uuid REFERENCES invoices (id),
    ADD COLUMN credit_reason         text,
    ADD COLUMN payment_wallet_txn_id uuid REFERENCES wallet_transactions (id);

ALTER TABLE invoices
    ADD CONSTRAINT invoices_credit_note_shape_chk CHECK (
        (invoice_type = 'CREDIT_NOTE') = (original_invoice_id IS NOT NULL)
        AND (invoice_type = 'CREDIT_NOTE') = (credit_reason IS NOT NULL)
    ),
    ADD CONSTRAINT invoices_credit_reason_chk CHECK (
        credit_reason IS NULL OR credit_reason IN ('ORDER_CANCELLED', 'RETURN_REFUND', 'ADMIN_ADJUSTMENT')
    ),
    ADD CONSTRAINT invoices_not_own_credit_chk CHECK (original_invoice_id IS NULL OR original_invoice_id <> id);

CREATE INDEX idx_invoices_original_invoice_id ON invoices (original_invoice_id) WHERE original_invoice_id IS NOT NULL;
CREATE INDEX idx_invoices_payment_wallet_txn_id ON invoices (payment_wallet_txn_id) WHERE payment_wallet_txn_id IS NOT NULL;

COMMENT ON COLUMN invoices.original_invoice_id IS
    'BR-252: the invoice this CREDIT_NOTE credits; NULL for every other type.';
COMMENT ON COLUMN invoices.credit_reason IS
    'BR-252: ORDER_CANCELLED | RETURN_REFUND | ADMIN_ADJUSTMENT. A code, never free text (BR-16).';
COMMENT ON COLUMN invoices.payment_wallet_txn_id IS
    'BR-251: the wallet_transactions row that paid this invoice (checkout ORDER_DEBIT), or refunded it.';

ALTER TABLE invoice_lines ADD COLUMN unit text;
COMMENT ON COLUMN invoice_lines.unit IS 'Unit of qty (kg for produce); NULL for a fee line.';

ALTER TABLE invoice_number_counters DROP CONSTRAINT invoice_number_counters_series_check;
ALTER TABLE invoice_number_counters
    ADD CONSTRAINT invoice_number_counters_series_check CHECK (series IN ('R', 'B', 'PF', 'PO', 'SUB', 'CN'));

COMMENT ON FUNCTION next_invoice_number(text, text) IS
    'Returns the next invoice number TOH/<fiscal_year>/<series>/<seq> (seq padded to >= 6 digits). '
    'Call it in the SAME transaction as the invoices INSERT: the counter row stays locked until '
    'that transaction ends, and a rollback returns the number. Series: R, B, PF, PO, SUB, CN.';

-- +migrate Down
-- Credit notes cannot exist without these columns. Their originals keep whatever status the
-- credit left them in (CREDIT_NOTED is a 0007 status, valid without this migration).
DELETE FROM invoice_lines WHERE invoice_id IN (SELECT id FROM invoices WHERE invoice_type::text = 'CREDIT_NOTE');
DELETE FROM invoices WHERE invoice_type::text = 'CREDIT_NOTE';
DELETE FROM invoice_number_counters WHERE series = 'CN';
ALTER TABLE invoice_number_counters DROP CONSTRAINT invoice_number_counters_series_check;
ALTER TABLE invoice_number_counters
    ADD CONSTRAINT invoice_number_counters_series_check CHECK (series IN ('R', 'B', 'PF', 'PO', 'SUB'));
COMMENT ON FUNCTION next_invoice_number(text, text) IS
    'Returns the next invoice number TOH/<fiscal_year>/<series>/<seq> (seq padded to >= 6 digits). '
    'Call it in the SAME transaction as the invoices INSERT: the counter row stays locked until '
    'that transaction ends, and a rollback returns the number. Series: R, B, PF, PO, SUB.';
ALTER TABLE invoice_lines DROP COLUMN IF EXISTS unit;
DROP INDEX IF EXISTS idx_invoices_payment_wallet_txn_id;
DROP INDEX IF EXISTS idx_invoices_original_invoice_id;
ALTER TABLE invoices
    DROP CONSTRAINT IF EXISTS invoices_not_own_credit_chk,
    DROP CONSTRAINT IF EXISTS invoices_credit_reason_chk,
    DROP CONSTRAINT IF EXISTS invoices_credit_note_shape_chk,
    DROP COLUMN IF EXISTS payment_wallet_txn_id,
    DROP COLUMN IF EXISTS credit_reason,
    DROP COLUMN IF EXISTS original_invoice_id;
