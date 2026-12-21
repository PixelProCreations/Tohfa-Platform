-- =============================================================================
-- 0269_order_payment_attempt_expired.sql
-- BR-330 (owner decision 2026-12-21): the payment page of a gateway order must expire the moment the
-- order stops being payable (cancelled by the customer or an admin, expired by the sweep, or its
-- stock moved by a warehouse reassignment) -- not be refunded after the customer has paid.
--
-- `payments.status` had no value for "this attempt was closed by us before it was paid". FAILED means
-- the gateway refused a charge, and reusing it would make a closed attempt indistinguishable from a
-- declined card in reconciliation, so one value is added: EXPIRED. It is written only for a
-- ref_type = 'ORDER' row that was still CREATED / AUTHORIZED, in the same transaction as the order
-- transition (orders.payment.service.ts closePaymentAttempts). A capture that arrives later still
-- overwrites it with CAPTURED (the refund-due safety net, BR-316.5).
--
-- Additive: a wider CHECK. No data changes, no new column. Idempotent via DROP ... IF EXISTS.
-- =============================================================================

-- +migrate Up

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check
    CHECK (status IN ('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED', 'EXPIRED'));

COMMENT ON CONSTRAINT payments_status_check ON payments IS
    'BR-330: EXPIRED = an order payment attempt closed by the platform (order cancelled / expired / its stock moved) before it was paid.';

-- +migrate Down

-- EXPIRED has no place in the old vocabulary: the nearest is FAILED (never paid).
UPDATE payments SET status = 'FAILED' WHERE status = 'EXPIRED';
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_status_check;
ALTER TABLE payments ADD CONSTRAINT payments_status_check
    CHECK (status IN ('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED'));
