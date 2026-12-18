/**
 * BR-309 against a real database: the shared stock-check statement (stockCheck.repo.ts) with the
 * rule (stockCheck.rule.ts), through the fulfilment service.
 *
 * Every test runs on one client inside BEGIN ... ROLLBACK (src/test/restockWorld.ts), so nothing is
 * committed. The world: one CONFIRMED wallet order at its own warehouse, line A 2.000 kg of a
 * 10.000 kg batch (8.000 left), line B 3.000 kg of a 3.000 kg batch (DEPLETED after checkout).
 */
import type pg from 'pg';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { pool } from '../../db/pool.js';
import { aScope, describeIfDatabase, newId } from '../../test/factories.js';
import { requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { buildRestockWorld, type RestockWorld } from '../../test/restockWorld.js';
import { createFulfilmentService } from './fulfilment.service.js';

describeIfDatabase('BR-309: order stock check and the shortage count (database)', () => {
  let ready = false;
  let client: pg.PoolClient;
  let world: RestockWorld;

  beforeAll(async () => {
    ready = await requireDatabaseTables('orders', 'stock_ledger', 'return_requests');
    if (ready) await requireTestDatabaseName(pool);
  });

  beforeEach(async (ctx) => {
    if (!ready) ctx.skip();
    client = await pool.connect();
    await client.query('BEGIN');
    world = await buildRestockWorld(client);
  });

  afterEach(async () => {
    if (!client) return;
    await client.query('ROLLBACK');
    client.release();
  });

  const service = () => createFulfilmentService({ db: client, events: { publish: async () => undefined } });

  async function cropOfBatch(batchId: string): Promise<string> {
    const res = await client.query<{ crop_id: string }>(`SELECT crop_id FROM inventory_batches WHERE id = $1`, [batchId]);
    return res.rows[0]!.crop_id;
  }

  async function addOrder(status: string, cropId: string, qtyKg: string): Promise<string> {
    const orderId = newId();
    await client.query(
      `INSERT INTO orders (id, order_number, customer_id, warehouse_id, status, payment_status, payment_method, subtotal, total_amount)
       VALUES ($1, $2, $3, $4, $5, 'PAID', 'WALLET', 10.00, 10.00)`,
      [orderId, `ORD-SC-${orderId.slice(0, 8)}`, world.customerId, world.warehouseId, status],
    );
    await client.query(
      `INSERT INTO order_items (id, order_id, crop_id, grade, qty_kg, unit_price, gst_rate, gst_amount, line_total)
       VALUES ($1, $2, $3, 'GRADE_1', $4, 1.00, 0, 0, 10.00)`,
      [newId(), orderId, cropId, qtyKg],
    );
    return orderId;
  }

  it("BR-309: an order whose checkout already took its stock is AVAILABLE, even off a DEPLETED batch", async () => {
    const result = await service().checkStock(aScope(), world.orderId);
    expect(result.status).toBe('AVAILABLE');
    const byItem = Object.fromEntries(result.lines.map((l) => [l.orderItemId, l]));
    expect(byItem[world.itemA]).toMatchObject({
      orderedKg: '2.000',
      reservedKg: '2.000',
      availableStockKg: '8.000',
      availableKg: '2.000',
      shortageKg: '0.000',
      status: 'IN_STOCK',
    });
    // The old maths read the DEPLETED batch's 0.000 and reported a 3.000 kg shortage.
    expect(byItem[world.itemB]).toMatchObject({
      orderedKg: '3.000',
      reservedKg: '3.000',
      availableStockKg: '0.000',
      availableKg: '3.000',
      shortageKg: '0.000',
      status: 'IN_STOCK',
    });
  });

  it('BR-309: a cancellation restock (RETURN_IN, ORDER_CANCEL) nets off the set-aside and returns to the free shelf', async () => {
    await client.query(
      `INSERT INTO stock_ledger (batch_id, warehouse_id, movement_type, qty_delta, balance_after, ref_type, ref_id, remarks)
       VALUES ($1, $2, 'RETURN_IN', 3.000, 0, 'ORDER_CANCEL', $3, 'BR-309 fixture')`,
      [world.batchB, world.warehouseId, world.orderId],
    );
    const result = await service().checkStock(aScope(), world.orderId);
    const lineB = result.lines.find((l) => l.orderItemId === world.itemB);
    expect(lineB).toMatchObject({ reservedKg: '0.000', availableStockKg: '3.000', availableKg: '3.000', status: 'IN_STOCK' });
  });

  it('BR-309: a real shortage when set-aside + free shelf is less than ordered', async () => {
    const cropA = await cropOfBatch(world.batchA);
    const orderId = await addOrder('CONFIRMED', cropA, '10.000');
    const result = await service().checkStock(aScope(), orderId);
    expect(result.status).toBe('INSUFFICIENT');
    expect(result.lines[0]).toMatchObject({
      reservedKg: '0.000',
      availableStockKg: '8.000',
      availableKg: '8.000',
      shortageKg: '2.000',
      status: 'SHORTAGE',
    });
  });

  it('BR-309: the summary counts only CONFIRMED orders with a shortage, and agrees with the single-order check', async () => {
    const cropA = await cropOfBatch(world.batchA);
    const shortConfirmed = await addOrder('CONFIRMED', cropA, '10.000');
    await addOrder('PACKED', cropA, '20.000');
    await addOrder('PENDING_PAYMENT', cropA, '20.000');

    const svc = service();
    const summary = await svc.getOrdersSummary(aScope(), { warehouseId: world.warehouseId });
    expect(summary.stockShortageOrders).toBe(1);

    const confirmed = await client.query<{ id: string }>(
      `SELECT id FROM orders WHERE warehouse_id = $1 AND status = 'CONFIRMED'`,
      [world.warehouseId],
    );
    const short: string[] = [];
    for (const { id } of confirmed.rows) {
      if ((await svc.checkStock(aScope(), id)).status === 'INSUFFICIENT') short.push(id);
    }
    expect(short).toEqual([shortConfirmed]);
  });
});
