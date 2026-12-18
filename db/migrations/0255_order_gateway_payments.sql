-- =============================================================================
-- 0255_order_gateway_payments.sql
-- BR-304 / BR-305 / BR-306 (owner decision 2026-12-15, all payment methods wanted): a customer
-- order can be paid by UPI / CARD / NETBANKING through Razorpay, not only from the wallet.
--
--   * orders.checkout_idempotency_key: the checkout Idempotency-Key of a gateway order. A wallet
--     order is found on replay through its ORDER_DEBIT ledger row; a gateway order has no ledger
--     row until it is paid, so the key is stored on the order. Unique per customer, so two
--     concurrent requests with the same key cannot both create an order.
--   * orders.payment_expires_at: when the unpaid order is expired by the order-payment-expiry-sweep
--     job (BR-306). Computed at checkout from system_config checkout.gateway_payment_window_minutes
--     and returned to the app as payment.expiresAt.
--   * orders.gst_rate_basis_points: the GST rate the order was priced at, so the invoice issued
--     when the payment is captured (BR-251) states what checkout charged even if the rate changed.
--   * payments: one row per order (ref_type 'ORDER'): the existing gateway-payment table the wallet
--     top-up already uses.
--   * system_config checkout.gateway_payment_window_minutes = 15 (a business value, read by the
--     service; never a literal in code). DO NOTHING on conflict: never overwrite an admin's value.
--
-- Additive only: three nullable columns, two partial indexes, one config row. Existing (wallet)
-- orders keep NULL in all three columns and are untouched. Idempotent (IF NOT EXISTS).
-- =============================================================================

-- +migrate Up

ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS checkout_idempotency_key text,
    ADD COLUMN IF NOT EXISTS payment_expires_at       timestamptz,
    ADD COLUMN IF NOT EXISTS gst_rate_basis_points    integer
        CHECK (gst_rate_basis_points IS NULL OR gst_rate_basis_points >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_customer_checkout_key
    ON orders (customer_id, checkout_idempotency_key)
    WHERE checkout_idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_pending_payment_expiry
    ON orders (payment_expires_at)
    WHERE status = 'PENDING_PAYMENT' AND channel = 'ONLINE';

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_order_ref
    ON payments (ref_id)
    WHERE ref_type = 'ORDER';

CREATE INDEX IF NOT EXISTS idx_payments_gateway_order_id
    ON payments (gateway_order_id);

COMMENT ON COLUMN orders.checkout_idempotency_key IS
    'BR-304: the checkout Idempotency-Key of a UPI/CARD/NETBANKING order; a replay returns this order and its gateway order. NULL for wallet orders (found through their ORDER_DEBIT row).';
COMMENT ON COLUMN orders.payment_expires_at IS
    'BR-306: an ONLINE order still PENDING_PAYMENT after this instant is cancelled by the order-payment-expiry-sweep job and its stock hold released. From system_config checkout.gateway_payment_window_minutes at checkout.';
COMMENT ON COLUMN orders.gst_rate_basis_points IS
    'BR-251 / BR-304: the retail GST rate (basis points of a percent) a gateway order was priced at; used for the invoice issued at capture.';

INSERT INTO system_config (key, value, data_type, description) VALUES
    ('checkout.gateway_payment_window_minutes',
     '15'::jsonb, 'number',
     'BR-306: minutes an online order paid by UPI/card/net banking may stay PENDING_PAYMENT (holding its stock and slot) before the order-payment-expiry-sweep job cancels it. A positive whole number; a missing or invalid value refuses gateway checkout (503 PAYMENT_GATEWAY_UNAVAILABLE) rather than holding stock without a deadline. Read by the order payment service -- NOT a literal in code.')
ON CONFLICT (key) DO NOTHING;

-- +migrate Down

DELETE FROM system_config WHERE key = 'checkout.gateway_payment_window_minutes';
DROP INDEX IF EXISTS idx_payments_gateway_order_id;
DROP INDEX IF EXISTS uq_payments_order_ref;
DROP INDEX IF EXISTS idx_orders_pending_payment_expiry;
DROP INDEX IF EXISTS uq_orders_customer_checkout_key;
ALTER TABLE orders
    DROP COLUMN IF EXISTS gst_rate_basis_points,
    DROP COLUMN IF EXISTS payment_expires_at,
    DROP COLUMN IF EXISTS checkout_idempotency_key;
