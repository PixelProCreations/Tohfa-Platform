/**
 * BR-338: one cart becomes at most one order, and one order is charged at most once.
 *
 * Real PostgreSQL through the real router and the shared pool, so the parallel requests really run
 * on separate connections. Rows are committed and removed afterwards.
 */
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { pool } from '../../db/pool.js';
import { buildCheckoutWorld, type CheckoutWorld } from '../../test/checkoutWorld.js';
import { databaseReady, describeIfDatabase, newId } from '../../test/factories.js';
import { orderPaymentService } from './orders.payment.service.js';

const ROUNDS = 4;
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describeIfDatabase('BR-338: one cart, one order, one charge (PostgreSQL, real router)', () => {
  const app = createApp();
  let world: CheckoutWorld;
  let crop: { id: string; name: string };
  let allocationId = '';
  let batchId = '';

  beforeAll(async () => {
    if (!(await databaseReady('payments'))) throw new Error('BR-338 needs a migrated test database');
    world = await buildCheckoutWorld();
    crop = await world.crop();
    const b = await world.batch(crop.id, { qtyKg: '500.000', expiresInDays: 30 });
    allocationId = b.onlineAllocationId;
    batchId = b.batchId;
  });
  afterAll(async () => {
    await world?.cleanup();
  });

  const fillCart = async (qtyKg = '2.000'): Promise<string> => {
    const res = await request(app)
      .put('/v1/cart')
      .set(world.customer.auth)
      .send({ warehouseId: world.warehouseId, items: [{ productId: crop.id, grade: 'GRADE_1', qtyKg }] });
    expect(res.status).toBe(200);
    return res.body.id as string;
  };
  const checkout = (paymentMethod: string, key: string = newId()) =>
    request(app)
      .post('/v1/orders')
      .set(world.customer.auth)
      .set('Idempotency-Key', key)
      .send({ fulfillmentType: 'WAREHOUSE_PICKUP', warehouseId: world.warehouseId, paymentMethod })
      .then((r) => r);
  const written = async (cartId: string) =>
    (
      await pool.query<{ orders: number; debits: number; payments: number; sales: number }>(
        `SELECT (SELECT count(*)::int FROM orders WHERE cart_id = $1) AS orders,
                (SELECT count(*)::int FROM wallet_transactions WHERE type = 'ORDER_DEBIT' AND ref_id = $1) AS debits,
                (SELECT count(*)::int FROM payments p JOIN orders o ON o.id = p.ref_id WHERE p.ref_type = 'ORDER' AND o.cart_id = $1) AS payments,
                (SELECT count(*)::int FROM stock_ledger l JOIN orders o ON o.id = l.ref_id
                  WHERE l.ref_type = 'ORDER' AND l.movement_type = 'SALE' AND o.cart_id = $1) AS sales`,
        [cartId],
      )
    ).rows[0]!;

  it.each([
    ['WALLET', 'WALLET'],
    ['WALLET', 'UPI'],
    ['UPI', 'CARD'],
  ])('BR-338a: %s and %s checkouts of one cart at once, with different keys, make one order; the other is 409 CONFLICT', async (a, b) => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const cartId = await fillCart();
      // Hold the cart row until both requests have read and priced the cart, so they truly overlap.
      const gate = await pool.connect();
      let results;
      try {
        await gate.query('BEGIN');
        await gate.query(`SELECT 1 FROM carts WHERE id = $1 FOR UPDATE`, [cartId]);
        const pending = Promise.all([checkout(a), checkout(b)]);
        await pause(250);
        await gate.query('COMMIT');
        results = await pending;
      } finally {
        gate.release();
      }
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      const winner = results.find((r) => r.status === 201)!;
      const loser = results.find((r) => r.status === 409)!;
      expect(loser.body.code).toBe('CONFLICT');
      const rows = await written(cartId);
      expect(rows.orders).toBe(1);
      expect(rows.debits + rows.payments).toBe(1);
      expect(rows.sales).toBe(winner.body.status === 'CONFIRMED' ? 1 : 0);
    }
  });

  it.each(['WALLET', 'UPI'])('BR-338b: the same key sent twice at once answers both with the one order (%s)', async (method) => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const cartId = await fillCart();
      const key = newId();
      const results = await Promise.all([checkout(method, key), checkout(method, key)]);
      expect(results.map((r) => r.status)).toEqual([201, 201]);
      expect(results[0]!.body.id).toBe(results[1]!.body.id);
      const rows = await written(cartId);
      expect(rows.orders).toBe(1);
      expect(rows.debits + rows.payments).toBe(1);
    }
  });

  it('BR-338c: a cart changed after it was priced is refused, never ordered at the old lines', async () => {
    const cartId = await fillCart('2.000');
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query(`SELECT 1 FROM carts WHERE id = $1 FOR UPDATE`, [cartId]);
      const pending = checkout('WALLET');
      await pause(400);
      await other.query(`UPDATE cart_items SET qty_kg = 3, line_total = 150 WHERE cart_id = $1`, [cartId]);
      await other.query(`UPDATE allocations SET reserved_qty = reserved_qty + 1 WHERE id = $1`, [allocationId]);
      await other.query('COMMIT');
      const res = await pending;
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CONFLICT');
    } finally {
      other.release();
    }
    expect(await written(cartId)).toEqual({ orders: 0, debits: 0, payments: 0, sales: 0 });
    const again = await checkout('WALLET');
    expect(again.status).toBe(201);
    expect(again.body.subtotal).toBe('150.00');
  });

  it('BR-338d: a cart that became an order is never reopened by an add that was already on its way', async () => {
    const cartId = await fillCart();
    const other = await pool.connect();
    let added;
    try {
      await other.query('BEGIN');
      await other.query(`UPDATE cart_items SET status = 'CONVERTED' WHERE cart_id = $1`, [cartId]);
      await other.query(`UPDATE carts SET status = 'CONVERTED' WHERE id = $1`, [cartId]);
      await other.query(`UPDATE allocations SET reserved_qty = reserved_qty - 2, consumed_qty = consumed_qty + 2 WHERE id = $1`, [allocationId]);
      const pending = request(app)
        .post('/v1/cart/items')
        .set(world.customer.auth)
        .send({ productId: crop.id, grade: 'GRADE_1', qtyKg: '1.000', warehouseId: world.warehouseId })
        .then((r) => r);
      await pause(400);
      await other.query('COMMIT');
      added = await pending;
    } finally {
      other.release();
    }
    expect(added.status).toBe(201);
    expect(added.body.id).not.toBe(cartId);
    expect(added.body.items).toHaveLength(1);
    const old = await pool.query<{ status: string }>(`SELECT status FROM carts WHERE id = $1`, [cartId]);
    expect(old.rows[0]!.status).toBe('CONVERTED');
  });

  it('BR-338e: adds and a checkout at once neither deadlock nor lose a reservation', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await fillCart();
      const add = () =>
        request(app)
          .post('/v1/cart/items')
          .set(world.customer.auth)
          .send({ productId: crop.id, grade: 'GRADE_1', qtyKg: '1.000', warehouseId: world.warehouseId })
          .then((r) => r);
      const [first, order, second] = await Promise.all([add(), checkout('WALLET'), add()]);
      expect([201, 409]).toContain(order!.status);
      for (const r of [first!, second!]) expect(r.status).toBeLessThan(500);
      await request(app).delete('/v1/cart').set(world.customer.auth);
      // Every hold is a live cart line or an unpaid order's converted line; nothing is left behind.
      const held = await pool.query<{ ok: boolean }>(
        `SELECT a.reserved_qty = COALESCE((
                  SELECT SUM(ci.qty_kg) FROM cart_items ci
                    LEFT JOIN orders o ON o.cart_id = ci.cart_id AND o.status = 'PENDING_PAYMENT'
                   WHERE ci.allocation_id = a.id AND (ci.status = 'HELD' OR (ci.status = 'CONVERTED' AND o.id IS NOT NULL))), 0) AS ok
           FROM allocations a WHERE a.id = $1`,
        [allocationId],
      );
      expect(held.rows[0]!.ok).toBe(true);
    }
  });

  it('BR-338f: a second captured payment for a paid order is never recorded as a charge of it; it is audited once for refund', async () => {
    const cartId = await fillCart();
    const placed = await checkout('UPI');
    expect(placed.status).toBe(201);
    const orderId = placed.body.id as string;
    const capture = (gatewayPaymentId: string) =>
      orderPaymentService.confirmCapture({
        orderId,
        gatewayOrderId: placed.body.payment.gatewayOrderId,
        gatewayPaymentId,
        amountPaise: Math.round(Number(placed.body.totalAmount) * 100),
        method: 'upi',
        signature: null,
        rawPayload: null,
        source: 'WEBHOOK',
        actorUserId: null,
      });
    const [one, two] = await Promise.all([capture(`pay_a_${orderId}`), capture(`pay_b_${orderId}`)]);
    expect([one.kind, two.kind].sort()).toEqual(['already', 'confirmed']);
    const winner = one.kind === 'confirmed' ? 'a' : 'b';
    const loser = winner === 'a' ? 'b' : 'a';
    // Redeliveries of both webhooks change nothing more.
    await capture(`pay_${winner}_${orderId}`);
    await capture(`pay_${loser}_${orderId}`);

    const payment = await pool.query<{ id: string; status: string }>(
      `SELECT gateway_payment_id AS id, status FROM payments WHERE ref_type = 'ORDER' AND ref_id = $1`,
      [orderId],
    );
    expect(payment.rows).toEqual([{ id: `pay_${winner}_${orderId}`, status: 'CAPTURED' }]);
    expect((await written(cartId)).sales).toBe(1);
    const audit = await pool.query<{ payment: string }>(
      `SELECT after->>'gatewayPaymentId' AS payment FROM audit_log
        WHERE entity_id = $1 AND action_code = 'order.payment.duplicate_capture'`,
      [orderId],
    );
    expect(audit.rows).toEqual([{ payment: `pay_${loser}_${orderId}` }]);
  });

  it('BR-337g: an order placed while its batch was good is still confirmed when the payment lands after midnight', async () => {
    await fillCart();
    const placed = await checkout('UPI');
    expect(placed.status).toBe(201);
    await world.setExpiry(batchId, -1);
    try {
      const outcome = await orderPaymentService.confirmCapture({
        orderId: placed.body.id,
        gatewayOrderId: placed.body.payment.gatewayOrderId,
        gatewayPaymentId: `pay_late_${placed.body.id}`,
        amountPaise: Math.round(Number(placed.body.totalAmount) * 100),
        method: 'upi',
        signature: null,
        rawPayload: null,
        source: 'WEBHOOK',
        actorUserId: null,
      });
      expect(outcome.kind).toBe('confirmed');
    } finally {
      await world.setExpiry(batchId, 30);
    }
  });
});
