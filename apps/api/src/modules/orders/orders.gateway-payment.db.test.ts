/**
 * BR-304 / BR-305 / BR-306 against PostgreSQL: the SQL of a gateway-paid order (UPI here, mock
 * provider, real HMAC signature). Proves what the unit test (orders.gateway-payment.test.ts) can
 * only assert through fakes:
 *   - a PENDING_PAYMENT order keeps the cart's allocation reservation as its hold and writes no
 *     SALE ledger row, no wallet row and no invoice;
 *   - verify converts that reservation into exactly one SALE row per batch, issues the invoice and
 *     confirms once (a replayed verify writes nothing more);
 *   - cancel releases the reservation once and writes no ledger row;
 *   - the expiry sweep does the same for an order past payment_expires_at.
 *
 * Every test runs on one client inside BEGIN ... ROLLBACK, so nothing is committed. Needs
 * migration 0255 (orders.checkout_idempotency_key etc.); fails loudly, never skips, when the
 * database is configured but not migrated (same policy as requireDatabaseTables).
 */
import type pg from 'pg';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { RoleCode } from '@tohfa/shared-types';
import { pool, type Executor } from '../../db/pool.js';
import { describeIfDatabase, aScope, newId } from '../../test/factories.js';
import { insertCrop, insertFarmerWithPlot, insertUser, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { savepointRunner } from '../../test/restockWorld.js';
import { MockPaymentGateway } from '../../payments/mock.gateway.js';
import type { Actor } from '../../auth/requireAuth.js';
import { createOrdersService } from './orders.service.js';
import { createOrderPaymentService } from './orders.payment.service.js';
import { ordersRepo } from './orders.repo.js';

const SECRET = 'db_test_key_secret';
const sign = (o: string, p: string) => createHmac('sha256', SECRET).update(`${o}|${p}`).digest('hex');

interface World {
  warehouseId: string;
  customerUserId: string;
  customerId: string;
  batchId: string;
  allocationId: string;
}

async function buildWorld(db: Executor): Promise<World> {
  const suffix = newId().slice(0, 8);
  const warehouseId = newId();
  await db.query(
    `INSERT INTO warehouses (id, code, name, type, address, city, pincode)
     VALUES ($1, $2, 'Gateway WH', 'MAIN', '1 Rd', 'Ooty', '643001')`,
    [warehouseId, `WH-GW-${suffix}`],
  );
  const customerUserId = await insertUser(db, 'CUSTOMER', 'Gateway Customer');
  const customerId = newId();
  await db.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3)`, [customerId, customerUserId, `C-GW-${suffix}`]);
  const { farmerId } = await insertFarmerWithPlot(db);
  const cropId = await insertCrop(db);
  const batchId = newId();
  await db.query(
    `INSERT INTO inventory_batches (id, batch_code, warehouse_id, crop_id, grade, source_farmer_id, qty_received)
     VALUES ($1, $2, $3, $4, 'GRADE_1', $5, 10.000)`,
    [batchId, `B-GW-${suffix}`, warehouseId, cropId, farmerId],
  );
  await db.query(
    `INSERT INTO stock_ledger (batch_id, warehouse_id, movement_type, qty_delta, balance_after, ref_type, remarks)
     VALUES ($1, $2, 'RECEIPT', 10.000, 0, 'fixture', 'gateway fixture')`,
    [batchId, warehouseId],
  );
  // The cart's hold: 2.000 kg reserved on the ONLINE allocation, exactly what the cart service writes.
  const allocationId = newId();
  await db.query(
    `INSERT INTO allocations (id, batch_id, warehouse_id, channel, allocated_qty, reserved_qty)
     VALUES ($1, $2, $3, 'ONLINE', 10.000, 2.000)`,
    [allocationId, batchId, warehouseId],
  );
  const cartId = newId();
  await db.query(
    `INSERT INTO carts (id, customer_id, warehouse_id, status, locked_at, locked_until)
     VALUES ($1, $2, $3, 'LOCKED', now(), now() + interval '1 hour')`,
    [cartId, customerId, warehouseId],
  );
  await db.query(
    `INSERT INTO cart_items (cart_id, crop_id, grade, qty_kg, unit_price, line_total, allocation_id, status)
     VALUES ($1, $2, 'GRADE_1', 2.000, 25.00, 50.00, $3, 'HELD')`,
    [cartId, cropId, allocationId],
  );
  return { warehouseId, customerUserId, customerId, batchId, allocationId };
}

describeIfDatabase('BR-304/BR-305/BR-306: gateway-paid online orders (PostgreSQL, rolled back)', () => {
  let ready = false;
  let client: pg.PoolClient;
  let world: World;

  beforeAll(async () => {
    ready = await requireDatabaseTables('orders', 'payments', 'allocations', 'cart_items', 'stock_ledger');
    if (!ready) return;
    await requireTestDatabaseName(pool);
    const col = await pool.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'checkout_idempotency_key'`,
    );
    if (col.rowCount === 0) {
      throw new Error('orders.checkout_idempotency_key is missing: apply db/migrations/0255_order_gateway_payments.sql first.');
    }
  });

  beforeEach(async (ctx) => {
    if (!ready) ctx.skip();
    client = await pool.connect();
    await client.query('BEGIN');
    world = await buildWorld(client);
  });

  afterEach(async () => {
    if (!client) return;
    await client.query('ROLLBACK');
    client.release();
  });

  const customer = (): Actor => ({ userId: world.customerUserId, roles: [{ code: RoleCode.CUSTOMER }], farmerId: null, customerId: world.customerId });
  const scope = () => aScope({ permission: 'order.place', roleCode: RoleCode.CUSTOMER, userId: world.customerUserId });

  function services(now: () => Date = () => new Date()) {
    const repo = { ...ordersRepo, isWarehouseMarketOpen: async () => true };
    const gateway = new MockPaymentGateway();
    const keys = () => ({ provider: 'mock' as const, keyId: 'rzp_test_db', keySecret: SECRET });
    const runTx = savepointRunner(client);
    const events = { publish: async () => undefined };
    const payments = createOrderPaymentService({ ordersRepo: repo, gateway, keys, db: client, runTx, events, now });
    const orders = createOrdersService({ repo, db: client, runTx, events, gateway, gatewayKeys: keys, now, paymentSvc: payments });
    return { orders, payments };
  }

  const reservation = async () =>
    (await client.query<{ reserved: string; consumed: string }>(
      `SELECT reserved_qty::text AS reserved, consumed_qty::text AS consumed FROM allocations WHERE id = $1`,
      [world.allocationId],
    )).rows[0]!;
  const saleRows = async (orderId: string) =>
    (await client.query<{ qty: string }>(
      `SELECT qty_delta::text AS qty FROM stock_ledger WHERE ref_type = 'ORDER' AND ref_id = $1 AND movement_type = 'SALE'`,
      [orderId],
    )).rows;
  const counts = async (orderId: string) =>
    (await client.query<{ invoices: number; walletRows: number }>(
      `SELECT (SELECT COUNT(*)::int FROM invoices WHERE order_id = $1) AS invoices,
              (SELECT COUNT(*)::int FROM wallet_transactions wt JOIN wallets w ON w.id = wt.wallet_id WHERE w.customer_id = $2) AS "walletRows"`,
      [orderId, world.customerId],
    )).rows[0]!;

  const body = { fulfillmentType: 'WAREHOUSE_PICKUP' as const, warehouseId: '', paymentMethod: 'UPI' as const };

  it('BR-304 / BR-305 (DB): pending order holds the reservation; verify converts it once and invoices once', async () => {
    const { orders } = services();
    const order = await orders.checkout(customer(), scope(), { ...body, warehouseId: world.warehouseId }, 'db-key-1');
    expect(order.status).toBe('PENDING_PAYMENT');
    expect(await reservation()).toEqual({ reserved: '2.000', consumed: '0.000' });
    expect(await saleRows(order.id)).toEqual([]);
    expect(await counts(order.id)).toEqual({ invoices: 0, walletRows: 0 });

    const replay = await orders.checkout(customer(), scope(), { ...body, warehouseId: world.warehouseId }, 'db-key-1');
    expect(replay.id).toBe(order.id);
    expect(replay.payment?.gatewayOrderId).toBe(order.payment?.gatewayOrderId);

    const gid = order.payment!.gatewayOrderId;
    const verified = await orders.verifyPayment(customer(), scope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_db_1', razorpaySignature: sign(gid, 'pay_db_1') });
    expect(verified.kind === 'order' && verified.order.status).toBe('CONFIRMED');
    expect(await reservation()).toEqual({ reserved: '0.000', consumed: '2.000' });
    expect(await saleRows(order.id)).toEqual([{ qty: '-2.000' }]);
    expect((await counts(order.id)).invoices).toBe(1);

    await orders.verifyPayment(customer(), scope(), order.id, { razorpayOrderId: gid, razorpayPaymentId: 'pay_db_1', razorpaySignature: sign(gid, 'pay_db_1') });
    expect(await saleRows(order.id)).toHaveLength(1);
    expect((await counts(order.id)).invoices).toBe(1);
    const pay = await client.query<{ status: string; gateway_payment_id: string }>(
      `SELECT status, gateway_payment_id FROM payments WHERE ref_type = 'ORDER' AND ref_id = $1`,
      [order.id],
    );
    expect(pay.rows).toEqual([{ status: 'CAPTURED', gateway_payment_id: 'pay_db_1' }]);
  });

  it('BR-306 (DB): cancelling a pending order releases the reservation once and writes no ledger row', async () => {
    const { orders } = services();
    const order = await orders.checkout(customer(), scope(), { ...body, warehouseId: world.warehouseId }, 'db-key-2');
    const res = await orders.cancelOwnOrder(customer(), scope(), order.id, 'no longer needed');
    expect(res.status).toBe('CANCELLED');
    expect(await reservation()).toEqual({ reserved: '0.000', consumed: '0.000' });
    expect(await saleRows(order.id)).toEqual([]);
    await expect(orders.cancelOwnOrder(customer(), scope(), order.id, 'again')).rejects.toMatchObject({ code: 'ORDER_NOT_AWAITING_PAYMENT' });
    expect(await reservation()).toEqual({ reserved: '0.000', consumed: '0.000' });
  });

  it('BR-306 (DB): the expiry sweep cancels an order past payment_expires_at and releases its hold; a rerun does nothing', async () => {
    let clock = new Date();
    const { orders, payments } = services(() => clock);
    const order = await orders.checkout(customer(), scope(), { ...body, warehouseId: world.warehouseId }, 'db-key-3');
    clock = new Date(new Date(order.payment!.expiresAt).getTime() + 1000);
    const first = await payments.expireUnpaidOrders(1000);
    expect(first.expired).toBeGreaterThanOrEqual(1);
    const status = await client.query<{ status: string }>(`SELECT status FROM orders WHERE id = $1`, [order.id]);
    expect(status.rows[0]!.status).toBe('CANCELLED');
    expect(await reservation()).toEqual({ reserved: '0.000', consumed: '0.000' });
    const again = await payments.expireUnpaidOrders(1000);
    expect(await reservation()).toEqual({ reserved: '0.000', consumed: '0.000' });
    expect(again.expired).toBe(0);
  });
});
