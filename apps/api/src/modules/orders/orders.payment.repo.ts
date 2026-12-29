/**
 * SQL for gateway-paid online orders (BR-315..BR-317). SQL only: every decision lives in
 * orders.payment.service.ts. Every method takes an Executor so the service can run several of
 * them in one transaction.
 *
 * The gateway payment of an order is ONE `payments` row (ref_type 'ORDER', ref_id the order),
 * the same table wallet top-ups use; migration 0263 makes it one row per order.
 *
 * Farm anonymity (BR-16): nothing here reads a farmer, farm or batch-origin column; the only
 * stock data touched is allocation ids and quantities, and none of it reaches a response.
 */
import type { Money } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { CartCheckoutItem } from './orders.repo.js';
import type {
  DeliverySlot,
  FulfillmentType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  ProduceGrade,
  SalesChannel,
} from './orders.schema.js';

export interface OrderGatewayPaymentRow {
  id: string;
  orderId: string;
  gatewayOrderId: string;
  gatewayPaymentId: string | null;
  amount: string;
  status: string;
  /** orders.payment_expires_at of the order (BR-317). */
  expiresAt: Date | null;
}

/** The order row a payment transition needs, read FOR UPDATE. */
export interface LockedOrderRow {
  id: string;
  orderNumber: string;
  customerId: string;
  /** customers.user_id: the invoice issuer / ledger actor when the webhook confirms. */
  customerUserId: string | null;
  warehouseId: string;
  cartId: string | null;
  channel: SalesChannel;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  totalAmount: string;
  paymentExpiresAt: Date | null;
  gstRateBasisPoints: number | null;
  fulfillmentType: FulfillmentType;
  deliveryDate: string | null;
  deliverySlot: DeliverySlot | null;
}

export interface OrderPaymentRepo {
  /** BR-317: raw system_config `checkout.gateway_payment_window_minutes`; undefined when missing. */
  getPaymentWindowMinutesRaw(db: Executor): Promise<unknown>;

  /** BR-315: the caller's gateway order created with this checkout Idempotency-Key. */
  findOrderIdByCheckoutKey(db: Executor, customerId: string, key: string): Promise<string | null>;

  insertOrderPayment(
    db: Executor,
    params: { orderId: string; gatewayOrderId: string; amount: Money; method: PaymentMethod },
  ): Promise<void>;

  findOrderPayment(db: Executor, orderId: string): Promise<OrderGatewayPaymentRow | null>;

  findOrderIdByGatewayOrderId(db: Executor, gatewayOrderId: string): Promise<string | null>;

  lockOrder(db: Executor, orderId: string): Promise<LockedOrderRow | null>;

  /**
   * The checkout lines of a PENDING_PAYMENT order, rebuilt from the cart it converted (the cart
   * items keep the allocation, which order_items do not): the input of
   * convertAllocationsAndAppendStockLedger at the capture.
   */
  findPendingOrderCheckoutItems(db: Executor, orderId: string): Promise<CartCheckoutItem[]>;

  /** PENDING_PAYMENT -> CONFIRMED / PAID. False when the order was no longer PENDING_PAYMENT. */
  markOrderConfirmedPaid(db: Executor, orderId: string): Promise<boolean>;

  markPaymentCaptured(
    db: Executor,
    params: {
      orderId: string;
      gatewayPaymentId: string;
      signature: string | null;
      method: string | null;
      rawPayload: Record<string, unknown> | null;
    },
  ): Promise<void>;

  /** BR-338: true when this second captured payment of the order was already recorded for refund. */
  duplicateCaptureRecorded(db: Executor, orderId: string, gatewayPaymentId: string): Promise<boolean>;

  /** A capture for a CANCELLED order: payment_status -> REFUND_DUE. False when nothing changed. */
  markOrderRefundDue(db: Executor, orderId: string): Promise<boolean>;

  /**
   * BR-330: closes the order's still-open payment attempt(s) (CREATED / AUTHORIZED -> EXPIRED) and
   * returns their ids; a second call finds none open and returns []. A CAPTURED / REFUNDED attempt is
   * never touched, so closing is safe to call for any order transition.
   */
  closeOpenOrderPayments(db: Executor, orderId: string): Promise<string[]>;

  /** PENDING_PAYMENT -> CANCELLED. False when the order was no longer PENDING_PAYMENT. */
  cancelPendingOrder(db: Executor, orderId: string, reason: string): Promise<boolean>;

  /**
   * BR-317: gives the order's held quantity back to its allocations. Flips the converted cart
   * lines to RELEASED and returns exactly what it released, so a second call releases nothing.
   */
  releasePendingOrderHold(db: Executor, orderId: string): Promise<{ allocationId: string; qtyKg: string }[]>;

  /** BR-317: the slot booking a cancelled delivery order no longer needs. */
  releaseDeliverySlot(db: Executor, warehouseId: string, slotDate: string, slot: DeliverySlot): Promise<void>;

  insertStatusHistory(
    db: Executor,
    entry: { orderId: string; from: OrderStatus; to: OrderStatus; changedBy: string | null; note: string },
  ): Promise<void>;

  /** BR-317: ONLINE PENDING_PAYMENT orders whose payment_expires_at is at or before `now`. */
  findExpiredPendingOrderIds(db: Executor, limit: number, now: Date): Promise<string[]>;
}

export const orderPaymentRepo: OrderPaymentRepo = {
  async getPaymentWindowMinutesRaw(db) {
    const res = await db.query<{ value: unknown }>(
      `SELECT value FROM system_config WHERE key = 'checkout.gateway_payment_window_minutes'`,
    );
    return res.rows[0]?.value;
  },

  async findOrderIdByCheckoutKey(db, customerId, key) {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM orders WHERE customer_id = $1 AND checkout_idempotency_key = $2 LIMIT 1`,
      [customerId, key],
    );
    return res.rows[0]?.id ?? null;
  },

  async insertOrderPayment(db, params) {
    await db.query(
      `INSERT INTO payments (gateway, gateway_order_id, amount, currency, method, status, ref_type, ref_id)
       VALUES ('razorpay', $1, $2::numeric, 'INR', $3, 'CREATED', 'ORDER', $4)`,
      [params.gatewayOrderId, params.amount, params.method, params.orderId],
    );
  },

  async findOrderPayment(db, orderId) {
    const res = await db.query<OrderGatewayPaymentRow>(
      `SELECT p.id, p.ref_id AS "orderId", p.gateway_order_id AS "gatewayOrderId",
              p.gateway_payment_id AS "gatewayPaymentId", p.amount::text AS amount, p.status,
              o.payment_expires_at AS "expiresAt"
         FROM payments p
         JOIN orders o ON o.id = p.ref_id
        WHERE p.ref_type = 'ORDER' AND p.ref_id = $1
        LIMIT 1`,
      [orderId],
    );
    return res.rows[0] ?? null;
  },

  async findOrderIdByGatewayOrderId(db, gatewayOrderId) {
    const res = await db.query<{ id: string }>(
      `SELECT ref_id AS id FROM payments
        WHERE ref_type = 'ORDER' AND gateway_order_id = $1
        LIMIT 1`,
      [gatewayOrderId],
    );
    return res.rows[0]?.id ?? null;
  },

  async lockOrder(db, orderId) {
    const res = await db.query<LockedOrderRow>(
      `SELECT o.id, o.order_number AS "orderNumber", o.customer_id AS "customerId",
              c.user_id AS "customerUserId", o.warehouse_id AS "warehouseId", o.cart_id AS "cartId",
              o.channel, o.status, o.payment_status AS "paymentStatus", o.payment_method AS "paymentMethod",
              o.total_amount::text AS "totalAmount", o.payment_expires_at AS "paymentExpiresAt",
              o.gst_rate_basis_points AS "gstRateBasisPoints", o.fulfilment_type AS "fulfillmentType",
              o.delivery_date::text AS "deliveryDate", o.delivery_slot AS "deliverySlot"
         FROM orders o
    LEFT JOIN customers c ON c.id = o.customer_id
        WHERE o.id = $1
          FOR UPDATE OF o`,
      [orderId],
    );
    return res.rows[0] ?? null;
  },

  async findPendingOrderCheckoutItems(db, orderId) {
    const res = await db.query<{
      id: string;
      cartId: string;
      productId: string;
      name: string;
      grade: ProduceGrade;
      qtyKg: string;
      unitPrice: string;
      lineTotal: string;
      allocationId: string | null;
      batchId: string | null;
    }>(
      `SELECT ci.id, ci.cart_id AS "cartId", ci.crop_id AS "productId", cm.name, ci.grade,
              ci.qty_kg::text AS "qtyKg", ci.unit_price::text AS "unitPrice",
              ci.line_total::text AS "lineTotal", ci.allocation_id AS "allocationId",
              a.batch_id AS "batchId"
         FROM orders o
         JOIN cart_items ci ON ci.cart_id = o.cart_id AND ci.status = 'CONVERTED'
         JOIN crop_master cm ON cm.id = ci.crop_id
    LEFT JOIN allocations a ON a.id = ci.allocation_id
        WHERE o.id = $1
        ORDER BY ci.created_at ASC`,
      [orderId],
    );
    return res.rows;
  },

  async markOrderConfirmedPaid(db, orderId) {
    const res = await db.query(
      `UPDATE orders
          SET status = 'CONFIRMED', payment_status = 'PAID', updated_at = now()
        WHERE id = $1 AND status = 'PENDING_PAYMENT'`,
      [orderId],
    );
    return (res.rowCount ?? 0) > 0;
  },

  async markPaymentCaptured(db, params) {
    await db.query(
      `UPDATE payments
          SET status = 'CAPTURED',
              gateway_payment_id = $2,
              gateway_signature = COALESCE($3, gateway_signature),
              method = COALESCE(CASE upper($4::text)
                                  WHEN 'UPI' THEN 'UPI'::payment_method
                                  WHEN 'CARD' THEN 'CARD'::payment_method
                                  WHEN 'NETBANKING' THEN 'NETBANKING'::payment_method
                                END, method),
              raw_payload = COALESCE($5::jsonb, raw_payload),
              captured_at = COALESCE(captured_at, now()),
              updated_at = now()
        WHERE ref_type = 'ORDER' AND ref_id = $1`,
      [
        params.orderId,
        params.gatewayPaymentId,
        params.signature,
        params.method,
        params.rawPayload === null ? null : JSON.stringify(params.rawPayload),
      ],
    );
  },

  async duplicateCaptureRecorded(db, orderId, gatewayPaymentId) {
    const res = await db.query(
      `SELECT 1 FROM audit_log
        WHERE entity_type = 'order' AND entity_id = $1
          AND action_code = 'order.payment.duplicate_capture'
          AND after->>'gatewayPaymentId' = $2
        LIMIT 1`,
      [orderId, gatewayPaymentId],
    );
    return (res.rowCount ?? 0) > 0;
  },

  async markOrderRefundDue(db, orderId) {
    const res = await db.query(
      `UPDATE orders
          SET payment_status = 'REFUND_DUE', updated_at = now()
        WHERE id = $1 AND status = 'CANCELLED' AND payment_status NOT IN ('REFUND_DUE', 'REFUNDED')`,
      [orderId],
    );
    return (res.rowCount ?? 0) > 0;
  },

  async closeOpenOrderPayments(db, orderId) {
    const res = await db.query<{ id: string }>(
      `UPDATE payments
          SET status = 'EXPIRED', updated_at = now()
        WHERE ref_type = 'ORDER' AND ref_id = $1 AND status IN ('CREATED', 'AUTHORIZED')
        RETURNING id`,
      [orderId],
    );
    return res.rows.map((r) => r.id);
  },

  async cancelPendingOrder(db, orderId, reason) {
    const res = await db.query(
      `UPDATE orders
          SET status = 'CANCELLED', cancelled_at = now(), cancellation_reason = $2, updated_at = now()
        WHERE id = $1 AND status = 'PENDING_PAYMENT'`,
      [orderId, reason],
    );
    return (res.rowCount ?? 0) > 0;
  },

  async releasePendingOrderHold(db, orderId) {
    // One statement: the lines flip CONVERTED -> RELEASED and exactly those quantities go back to
    // their allocations' reserved_qty. A replay finds no CONVERTED line and releases nothing.
    const res = await db.query<{ allocationId: string; qtyKg: string }>(
      `WITH released AS (
         UPDATE cart_items ci
            SET status = 'RELEASED', updated_at = now()
           FROM orders o
          WHERE o.id = $1 AND ci.cart_id = o.cart_id AND ci.status = 'CONVERTED'
         RETURNING ci.allocation_id, ci.qty_kg
       ), per_allocation AS (
         SELECT allocation_id, SUM(qty_kg) AS qty
           FROM released
          WHERE allocation_id IS NOT NULL
          GROUP BY allocation_id
       )
       UPDATE allocations a
          SET reserved_qty = GREATEST(0, a.reserved_qty - pa.qty), updated_at = now()
         FROM per_allocation pa
        WHERE a.id = pa.allocation_id
       RETURNING a.id AS "allocationId", pa.qty::text AS "qtyKg"`,
      [orderId],
    );
    return res.rows;
  },

  async releaseDeliverySlot(db, warehouseId, slotDate, slot) {
    await db.query(
      `UPDATE delivery_slots
          SET booked_orders = GREATEST(0, booked_orders - 1), updated_at = now()
        WHERE warehouse_id = $1 AND slot_date = $2 AND slot = $3`,
      [warehouseId, slotDate, slot],
    );
  },

  async insertStatusHistory(db, entry) {
    await db.query(
      `INSERT INTO order_status_history (order_id, from_status, to_status, changed_by, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [entry.orderId, entry.from, entry.to, entry.changedBy, entry.note],
    );
  },

  async findExpiredPendingOrderIds(db, limit, now) {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM orders
        WHERE channel = 'ONLINE' AND status = 'PENDING_PAYMENT'
          AND payment_expires_at IS NOT NULL AND payment_expires_at <= $1::timestamptz
        ORDER BY payment_expires_at ASC
        LIMIT $2`,
      [now.toISOString(), limit],
    );
    return res.rows.map((r) => r.id);
  },
};
