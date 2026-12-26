/**
 * BR-337: a batch past its expiry date (Asia/Kolkata) is not stock: it is not listed, reserved,
 * quoted, checked out or counted when an order is picked. "Expired" is the counter sale's meaning
 * (BR-89e, BR-95d): the expiry day itself is still sold, and a batch with no expiry date never expires.
 *
 * Real PostgreSQL through the real router; rows are committed and removed afterwards.
 */
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../app.js';
import { pool } from '../../db/pool.js';
import { buildCheckoutWorld, type CheckoutWorld } from '../../test/checkoutWorld.js';
import { aScope, databaseReady, describeIfDatabase, newId } from '../../test/factories.js';
import { allocationsRepo } from '../allocations/allocations.repo.js';
import { catalogRepo } from '../catalog/catalog.repo.js';
import { stockCheckRepo } from '../orders/stockCheck.repo.js';
import { evaluateOrderStock } from '../orders/stockCheck.rule.js';
import { salesReadRepo } from '../sales-read/sales-read.repo.js';

describeIfDatabase('BR-337: expired produce is not sold (PostgreSQL, real router)', () => {
  const app = createApp();
  let world: CheckoutWorld;

  beforeAll(async () => {
    if (!(await databaseReady('allocations'))) throw new Error('BR-337 needs a migrated test database');
    world = await buildCheckoutWorld();
  });
  afterAll(async () => {
    await world?.cleanup();
  });

  const put = (items: { productId: string; qtyKg: string }[]) =>
    request(app)
      .put('/v1/cart')
      .set(world.customer.auth)
      .send({ warehouseId: world.warehouseId, items: items.map((i) => ({ ...i, grade: 'GRADE_1' })) });
  const checkoutBody = (paymentMethod: string) => ({
    fulfillmentType: 'WAREHOUSE_PICKUP',
    warehouseId: world.warehouseId,
    paymentMethod,
  });
  const detail = async (cropId: string) => (await request(app).get(`/v1/catalog/products/${cropId}`).set(world.customer.auth)).body;
  const search = async (name: string) =>
    (await request(app).get('/v1/catalog/search').query({ q: name }).set(world.customer.auth)).body.items as Record<string, unknown>[];
  const listed = async (cropId: string) => {
    const res = await request(app)
      .get('/v1/catalog/products')
      .query({ warehouseId: world.warehouseId, limit: 100 })
      .set(world.customer.auth);
    expect(res.status).toBe(200);
    return (res.body.items as Record<string, unknown>[]).filter((i) => i.id === cropId);
  };
  const reserved = async (allocationId: string) =>
    (await pool.query<{ q: string }>(`SELECT reserved_qty::text AS q FROM allocations WHERE id = $1`, [allocationId])).rows[0]!.q;
  const moneyAndOrders = async () =>
    (
      await pool.query(
        `SELECT (SELECT balance::text FROM wallets WHERE id = $1) AS balance,
                (SELECT count(*)::int FROM orders WHERE customer_id = $2) AS orders`,
        [world.customer.walletId, world.customer.customerId],
      )
    ).rows[0];

  it('BR-337a: a product whose only batch has expired is offered nowhere in the catalogue', async () => {
    const crop = await world.crop();
    await world.batch(crop.id, { qtyKg: '10.000', expiresInDays: -1 });
    for (const row of [...(await listed(crop.id)), ...(await search(crop.name)), await detail(crop.id)]) {
      expect(row).toMatchObject({ id: crop.id, availability: 'RESTOCKING_SOON' });
    }
    const featured = await catalogRepo.getFeaturedProducts(pool, world.warehouseId);
    expect(featured.map((f) => f.crop_id)).not.toContain(crop.id);
  });

  it('BR-337b: only unexpired kilograms are counted; the expiry day itself and "no expiry date" still sell', async () => {
    const crop = await world.crop();
    await world.batch(crop.id, { qtyKg: '10.000', expiresInDays: -1 });
    await world.batch(crop.id, { qtyKg: '2.000', expiresInDays: 0 });
    await world.batch(crop.id, { qtyKg: '3.000', expiresInDays: null });
    expect(Number((await detail(crop.id)).availableQty)).toBe(5);
    expect(Number((await listed(crop.id))[0]!.availableQty)).toBe(5);
    expect(Number((await search(crop.name))[0]!.availableQty)).toBe(5);
  });

  it('BR-337c: the cart reserves nothing from an expired batch, and takes the good batch when there is one', async () => {
    const crop = await world.crop();
    const old = await world.batch(crop.id, { qtyKg: '10.000', expiresInDays: -1 });
    const add = () =>
      request(app)
        .post('/v1/cart/items')
        .set(world.customer.auth)
        .send({ productId: crop.id, grade: 'GRADE_1', qtyKg: '1.000', warehouseId: world.warehouseId });
    const refused = await add();
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('STOCK_UNAVAILABLE');
    expect(await reserved(old.onlineAllocationId)).toBe('0.000');

    const good = await world.batch(crop.id, { qtyKg: '2.000', expiresInDays: 5 });
    expect((await add()).status).toBe(201);
    expect(await reserved(old.onlineAllocationId)).toBe('0.000');
    expect(await reserved(good.onlineAllocationId)).toBe('1.000');
  });

  it('BR-337d: a line whose batch expires while held is UNAVAILABLE, and quote and every checkout method refuse it', async () => {
    const crop = await world.crop();
    const held = await world.batch(crop.id, { qtyKg: '5.000', expiresInDays: 0 });
    expect((await put([{ productId: crop.id, qtyKg: '2.000' }])).status).toBe(200);
    await world.setExpiry(held.batchId, -1);

    const cart = await request(app).get('/v1/cart').set(world.customer.auth);
    expect(cart.body.items[0]).toMatchObject({ availability: 'UNAVAILABLE', availableKg: '0.000' });

    const before = await moneyAndOrders();
    const quote = await request(app).post('/v1/orders/quote').set(world.customer.auth).send(checkoutBody('WALLET'));
    expect(quote.status).toBe(409);
    expect(quote.body.code).toBe('STOCK_UNAVAILABLE');
    for (const method of ['WALLET', 'UPI']) {
      const res = await request(app)
        .post('/v1/orders')
        .set(world.customer.auth)
        .set('Idempotency-Key', newId())
        .send(checkoutBody(method));
      expect(res.status).toBe(409);
      expect(res.body.code).toBe('STOCK_UNAVAILABLE');
    }
    expect(await moneyAndOrders()).toEqual(before);

    // The app's recovery (send the lines again) moves the line to a good batch and checkout works.
    await world.batch(crop.id, { qtyKg: '5.000', expiresInDays: 3 });
    expect((await put([{ productId: crop.id, qtyKg: '2.000' }])).status).toBe(200);
    expect(await reserved(held.onlineAllocationId)).toBe('0.000');
    const placed = await request(app)
      .post('/v1/orders')
      .set(world.customer.auth)
      .set('Idempotency-Key', newId())
      .send(checkoutBody('WALLET'));
    expect(placed.status).toBe(201);
  });

  it('BR-337h: adding to a line whose batch expired moves the whole line and its hold to the good batch', async () => {
    const crop = await world.crop();
    const old = await world.batch(crop.id, { qtyKg: '5.000', expiresInDays: 0 });
    expect((await put([{ productId: crop.id, qtyKg: '2.000' }])).status).toBe(200);
    await world.setExpiry(old.batchId, -1);
    const add = (qtyKg: string) =>
      request(app)
        .post('/v1/cart/items')
        .set(world.customer.auth)
        .send({ productId: crop.id, grade: 'GRADE_1', qtyKg, warehouseId: world.warehouseId });

    const good = await world.batch(crop.id, { qtyKg: '4.000', expiresInDays: 5 });
    // 2 held + 3 more is above the 4 kg good batch: refused, and the old hold is untouched.
    const refused = await add('3.000');
    expect(refused.status).toBe(409);
    expect(await reserved(old.onlineAllocationId)).toBe('2.000');
    expect(await reserved(good.onlineAllocationId)).toBe('0.000');

    const added = await add('1.000');
    expect(added.status).toBe(201);
    expect(added.body.items[0]).toMatchObject({ qtyKg: '3.000', lineTotal: '150.00', availability: 'LOW_STOCK' });
    expect(await reserved(old.onlineAllocationId)).toBe('0.000');
    expect(await reserved(good.onlineAllocationId)).toBe('3.000');
  });

  it('BR-337e: the allocation dashboard, the channel check and the market-day figure count no expired stock', async () => {
    const crop = await world.crop();
    await world.batch(crop.id, { qtyKg: '10.000', expiresInDays: -1, channels: { ONLINE: '6.000', LIVE_MARKET: '4.000' } });
    expect(await allocationsRepo.getAvailableQuantityForChannel(pool, world.warehouseId, crop.id, 'ONLINE')).toBe('0.000');
    const scope = aScope({ permission: 'inventory.allocation.view' });
    const page = await allocationsRepo.listAllocations(pool, scope, { warehouseId: world.warehouseId, limit: 100 } as never);
    const rows = page.items.filter((i) => i.cropId === crop.id);
    expect(rows.map((r) => r.availableQtyKg)).toEqual(['0.000', '0.000']);
    expect(rows.map((r) => r.allocatedQtyKg).sort()).toEqual(['4.000', '6.000']);

    await pool.query(`UPDATE warehouses SET is_market_day_venue = true WHERE id = $1`, [world.warehouseId]);
    const market = await salesReadRepo.marketAllocation(pool, scope, { warehouseId: world.warehouseId } as never);
    expect(market.find((m) => m.productId === crop.id)).toMatchObject({ allocatedQtyKg: '4.000', remainingQtyKg: '0.000' });
  });

  it('BR-337f: at pick time expired stock covers nothing: neither the free shelf nor what was set aside', async () => {
    const crop = await world.crop();
    const batch = await world.batch(crop.id, { qtyKg: '5.000', expiresInDays: 0 });
    expect((await put([{ productId: crop.id, qtyKg: '2.000' }])).status).toBe(200);
    const placed = await request(app)
      .post('/v1/orders')
      .set(world.customer.auth)
      .set('Idempotency-Key', newId())
      .send(checkoutBody('WALLET'));
    expect(placed.status).toBe(201);
    const check = async () => {
      const result = evaluateOrderStock(await stockCheckRepo.stockFigures(pool, { orderId: placed.body.id }));
      return { status: result.status, line: result.lines[0]! };
    };
    expect((await check()).status).toBe('AVAILABLE');

    await world.setExpiry(batch.batchId, -1);
    const expired = await check();
    expect(expired.status).toBe('INSUFFICIENT');
    expect(expired.line).toMatchObject({ reservedKg: '0.000', availableStockKg: '0.000', shortageKg: '2.000' });

    await world.batch(crop.id, { qtyKg: '4.000', expiresInDays: 4 });
    expect(await check()).toMatchObject({ status: 'AVAILABLE', line: { availableStockKg: '4.000' } });

    // An order already packed was picked while the batch was good: its record does not change later.
    await pool.query(`UPDATE orders SET status = 'PACKED' WHERE id = $1`, [placed.body.id]);
    expect((await check()).line.reservedKg).toBe('2.000');
  });
});
