-- =============================================================================
-- 0264_goods_receipt_shortfall.sql
-- BR-321 (owner, 2026-12-15: "yes, draft and implement"): a farmer delivery received short of what
-- the purchase order still expected records the shortfall and why, and an admin can close a
-- partially received purchase order short.
--
--   1. goods_receipts.shortfall_qty_kg / shortfall_reason / shortfall_note: computed and written by
--      the API at receipt creation (never by the client). All three NULL when the receipt was not
--      short. Existing receipts keep NULL: nothing is computed retroactively.
--   2. purchase_orders.short_closed_at / short_closed_by / short_close_reason / short_close_note:
--      set together when an admin closes a PARTIALLY_RECEIVED order short (it becomes RECEIVED).
--   3. The reason set is a CHECK, like goods_receipts.package_unit (0078): it is part of the HTTP
--      contract (docs/openapi.yaml ShortfallReason) and of the Zod schema. UNCONFIRMED set (BR-321);
--      changing it is a new migration that replaces the constraint.
--   4. GOODS_RECEIPT_SHORT in-app templates (en, ta) for the farmer notification. The reason is the
--      code only; the admin's note is never sent.
--
-- Additive only: nullable columns, constraints that every existing row satisfies, two template
-- rows. No enum value is added: po_status already has PARTIALLY_RECEIVED and RECEIVED (0001).
-- Idempotent (IF NOT EXISTS / ON CONFLICT DO NOTHING). Payouts are untouched (price x accepted).
-- =============================================================================

-- +migrate Up

ALTER TABLE goods_receipts
    ADD COLUMN IF NOT EXISTS shortfall_qty_kg numeric(12,3)
        CONSTRAINT goods_receipts_shortfall_qty_chk
        CHECK (shortfall_qty_kg IS NULL OR shortfall_qty_kg > 0),
    ADD COLUMN IF NOT EXISTS shortfall_reason text
        CONSTRAINT goods_receipts_shortfall_reason_chk
        CHECK (shortfall_reason IS NULL OR shortfall_reason IN
            ('TRANSIT_LOSS', 'WEIGHING_DIFFERENCE', 'PARTIAL_HARVEST', 'FARMER_NOT_DELIVERED_BALANCE', 'OTHER')),
    ADD COLUMN IF NOT EXISTS shortfall_note text
        CONSTRAINT goods_receipts_shortfall_note_chk
        CHECK (shortfall_note IS NULL OR char_length(shortfall_note) BETWEEN 1 AND 500);

ALTER TABLE goods_receipts DROP CONSTRAINT IF EXISTS goods_receipts_shortfall_pair_chk;
ALTER TABLE goods_receipts
    ADD CONSTRAINT goods_receipts_shortfall_pair_chk CHECK (
        -- a quantity always comes with its reason, and a reason or note never without a quantity
        (shortfall_qty_kg IS NULL) = (shortfall_reason IS NULL)
        AND (shortfall_note IS NULL OR shortfall_qty_kg IS NOT NULL)
        AND (shortfall_reason IS DISTINCT FROM 'OTHER' OR shortfall_note IS NOT NULL)
    );

COMMENT ON COLUMN goods_receipts.shortfall_qty_kg IS
    'BR-321: max(0, outstanding before this receipt - gross_qty_kg), computed by the API; NULL when not short or recorded before 0264.';
COMMENT ON COLUMN goods_receipts.shortfall_reason IS
    'BR-321: why the delivery was short (UNCONFIRMED set); set exactly when shortfall_qty_kg is.';
COMMENT ON COLUMN goods_receipts.shortfall_note IS
    'BR-321: the admin''s note on the shortfall; required for OTHER. Admin surface only, never sent to the farmer.';

ALTER TABLE purchase_orders
    ADD COLUMN IF NOT EXISTS short_closed_at    timestamptz,
    ADD COLUMN IF NOT EXISTS short_closed_by    uuid REFERENCES users (id),
    ADD COLUMN IF NOT EXISTS short_close_reason text
        CONSTRAINT purchase_orders_short_close_reason_chk
        CHECK (short_close_reason IS NULL OR short_close_reason IN
            ('TRANSIT_LOSS', 'WEIGHING_DIFFERENCE', 'PARTIAL_HARVEST', 'FARMER_NOT_DELIVERED_BALANCE', 'OTHER')),
    ADD COLUMN IF NOT EXISTS short_close_note   text
        CONSTRAINT purchase_orders_short_close_note_chk
        CHECK (short_close_note IS NULL OR char_length(short_close_note) BETWEEN 1 AND 500);

ALTER TABLE purchase_orders DROP CONSTRAINT IF EXISTS purchase_orders_short_close_chk;
ALTER TABLE purchase_orders
    ADD CONSTRAINT purchase_orders_short_close_chk CHECK (
        -- closed short: all of when / who / why, and only on a RECEIVED order
        ((short_closed_at IS NULL) = (short_closed_by IS NULL))
        AND ((short_closed_at IS NULL) = (short_close_reason IS NULL))
        AND (short_close_note IS NULL OR short_closed_at IS NOT NULL)
        AND (short_close_reason IS DISTINCT FROM 'OTHER' OR short_close_note IS NOT NULL)
        AND (short_closed_at IS NULL OR status = 'RECEIVED')
    );

CREATE INDEX IF NOT EXISTS idx_purchase_orders_short_closed_by ON purchase_orders (short_closed_by);

COMMENT ON COLUMN purchase_orders.short_closed_at IS
    'BR-321: when an admin closed this PARTIALLY_RECEIVED order short (the balance will not be delivered); NULL otherwise.';

INSERT INTO notification_templates (code, channel, locale, subject, body_template, is_active) VALUES
    ('GOODS_RECEIPT_SHORT', 'IN_APP', 'en', 'Delivery received short',
     'GRN {{grnNumber}}: your {{produceName}} delivery was short by {{shortfallKg}} kg (reason: {{reasonCode}}).', true),
    ('GOODS_RECEIPT_SHORT', 'IN_APP', 'ta', 'விநியோகம் குறைவாகப் பெறப்பட்டது',
     'GRN {{grnNumber}}: உங்கள் {{produceName}} விநியோகம் {{shortfallKg}} கிலோ குறைவாக இருந்தது (காரணம்: {{reasonCode}}).', true)
ON CONFLICT (code, channel, locale) DO NOTHING;

-- +migrate Down

-- Templates already referenced by a sent notification are kept (FK); only unused ones go.
DELETE FROM notification_templates t
 WHERE t.code = 'GOODS_RECEIPT_SHORT'
   AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.template_id = t.id);

DROP INDEX IF EXISTS idx_purchase_orders_short_closed_by;
ALTER TABLE purchase_orders
    DROP CONSTRAINT IF EXISTS purchase_orders_short_close_chk,
    DROP COLUMN IF EXISTS short_close_note,
    DROP COLUMN IF EXISTS short_close_reason,
    DROP COLUMN IF EXISTS short_closed_by,
    DROP COLUMN IF EXISTS short_closed_at;

ALTER TABLE goods_receipts
    DROP CONSTRAINT IF EXISTS goods_receipts_shortfall_pair_chk,
    DROP COLUMN IF EXISTS shortfall_note,
    DROP COLUMN IF EXISTS shortfall_reason,
    DROP COLUMN IF EXISTS shortfall_qty_kg;
