/**
 * BR-283 PostgreSQL integration tests (owner decision 2026-12-11, "yes remove the 50 fallback"):
 * the customer price is the live retail price, else the live fair-price ceiling for that crop and
 * grade; with neither the product is NOT sold. It is left out of the catalog (list, search,
 * featured, detail) and the cart refuses it with 404 NOT_FOUND, meta.reason PRICE_NOT_SET,
 * writing nothing. The API never invents a price (the old COALESCE(..., '50.00') did).
 *
 * Written test-first: against the '50.00' fallback every "absent / refused" assertion below fails.
 *
 * Rows are committed (the HTTP layer runs its own transactions), each crop name carries a random
 * tag, and the stock sits in a warehouse of its own, so nothing here collides with other suites.
 */
import { beforeAll, expect, it as vitestIt } from 'vitest';
import request from 'supertest';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { pool as poolInstance } from '../../db/pool.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { ensureStandardUsers, requireDatabaseTables } from '../../test/dbFixtures.js';
import { catalogRepo } from './catalog.repo.js';
import { cartRepo } from '../cart/cart.repo.js';

describeIfDatabase('BR-283: no invented customer price (PostgreSQL)', () => {
  let pool: typeof poolInstance;
  let ready = false;
  const app = createApp();
  const rand = Math.floor(100000 + Math.random() * 900000);
  const tag = `Unpriced283x${rand}`;
  const ids = {
    wh: newId(),
    cu: newId(),
    cust: newId(),
    fu: newId(),
    farmer: newId(),
    cropNone: newId(),
    cropCeiling: newId(),
    cropRetail: newId(),
    cropMixed: newId(),
  };
  /** ONLINE allocation per crop+grade, to prove a refused add reserves nothing. */
  const allocationOf: Record<string, string> = {};
  let token = '';

  const it = (name: string, fn: () => Promise<void>) => {
    vitestIt(name, async (ctx) => {
      if (!ready) return ctx.skip();
      await fn();
    });
  };

  const IST_YESTERDAY = `((now() AT TIME ZONE 'Asia/Kolkata')::date - 1)`;

  beforeAll(async () => {
    ready = await requireDatabaseTables(
      'fair_prices',
      'retail_prices',
      'crop_master',
      'inventory_batches',
      'allocations',
      'warehouses',
      'carts',
      'cart_items',
      'customers',
    );
    if (!ready) return;
    ({ pool } = await import('../../db/pool.js'));
    await ensureStandardUsers(pool, 'userSuperAdmin');

    await pool.query(
      `INSERT INTO warehouses (id, code, name, type, address, city, pincode, is_market_open)
       VALUES ($1, $2, 'BR283 WH', 'MAIN', '1 Price Rd', 'Coonoor', '643101', true)`,
      [ids.wh, `WH-283-${rand}`],
    );
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES
         ($1, $3, 'BR283 Customer', 'CUSTOMER', 'ACTIVE'),
         ($2, $4, 'BR283 Farmer', 'FARMER', 'ACTIVE')`,
      [ids.cu, ids.fu, `+919644${rand}`, `+919655${rand}`],
    );
    await pool.query(`INSERT INTO customers (id, user_id, customer_code) VALUES ($1, $2, $3)`, [
      ids.cust,
      ids.cu,
      `CUST-283-${rand}`,
    ]);
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, application_status) VALUES ($1, $2, $3, 'APPROVED')`,
      [ids.farmer, ids.fu, `FARM-283-${rand}`],
    );
    const cat = await pool.query<{ id: string }>(`SELECT id FROM categories WHERE is_active LIMIT 1`);

    const crops: Array<[string, string]> = [
      [ids.cropNone, 'none'],
      [ids.cropCeiling, 'ceiling'],
      [ids.cropRetail, 'retail'],
      [ids.cropMixed, 'mixed'],
    ];
    for (const [crop, suffix] of crops) {
      await pool.query(`INSERT INTO crop_master (id, category_id, slug, name) VALUES ($1, $2, $3, $4)`, [
        crop,
        cat.rows[0]!.id,
        `${tag.toLowerCase()}-${suffix}`,
        `${tag} ${suffix}`,
      ]);
    }

    const stock: Array<[string, 'GRADE_1' | 'GRADE_2']> = [
      [ids.cropNone, 'GRADE_1'],
      [ids.cropCeiling, 'GRADE_1'],
      [ids.cropRetail, 'GRADE_1'],
      [ids.cropMixed, 'GRADE_1'],
      [ids.cropMixed, 'GRADE_2'],
    ];
    for (const [crop, grade] of stock) {
      const batch = newId();
      await pool.query(
        `INSERT INTO inventory_batches (id, batch_code, warehouse_id, crop_id, grade, source_farmer_id, qty_received, qty_available, status)
         VALUES ($1, $2, $3, $4, $5::produce_grade, $6, 100.000, 100.000, 'ACTIVE')`,
        [batch, `B283-${batch.slice(0, 8)}`, ids.wh, crop, grade, ids.farmer],
      );
      const allocation = newId();
      await pool.query(
        `INSERT INTO allocations (id, batch_id, warehouse_id, channel, allocated_qty, consumed_qty, reserved_qty)
         VALUES ($1, $2, $3, 'ONLINE', 50.000, 0, 0)`,
        [allocation, batch, ids.wh],
      );
      allocationOf[`${crop}:${grade}`] = allocation;
    }

    // cropNone: no retail price, no ceiling. cropCeiling: ceiling 77.00 only.
    // cropRetail: ceiling 90.00 and retail 66.00. cropMixed: GRADE_1 ceiling 70.00, GRADE_2 nothing.
    const ceilings: Array<[string, string]> = [
      [ids.cropCeiling, '77.00'],
      [ids.cropRetail, '90.00'],
      [ids.cropMixed, '70.00'],
    ];
    for (const [crop, price] of ceilings) {
      await pool.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, 'GRADE_1', $2::numeric, ${IST_YESTERDAY}, $3)`,
        [crop, price, IDS.userSuperAdmin],
      );
    }
    await pool.query(
      `INSERT INTO retail_prices (crop_id, grade, price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 66.00, ${IST_YESTERDAY}, $2)`,
      [ids.cropRetail, IDS.userSuperAdmin],
    );

    token = signAccessToken({ sub: ids.cu, roles: [{ code: 'CUSTOMER' }], farmerId: null, customerId: ids.cust });
  });

  type Item = { id: string; grade: string | null; pricePerKg: string | null; availability: string };
  const rowsFor = (items: Item[], cropId: string) => items.filter((p) => p.id === cropId);

  it('BR-283a: catalog list leaves out a product with no retail price and no ceiling; ceiling-only shows the ceiling; retail wins', async () => {
    const res = await request(app).get('/v1/catalog/products').query({ warehouseId: ids.wh, limit: 50 });
    expect(res.status).toBe(200);
    const items = res.body.items as Item[];

    // Absent altogether: not IN_STOCK at an invented price, not RESTOCKING_SOON either.
    expect(rowsFor(items, ids.cropNone)).toEqual([]);
    expect(rowsFor(items, ids.cropCeiling)).toMatchObject([{ grade: 'GRADE_1', pricePerKg: '77.00', availability: 'IN_STOCK' }]);
    expect(rowsFor(items, ids.cropRetail)).toMatchObject([{ grade: 'GRADE_1', pricePerKg: '66.00', availability: 'IN_STOCK' }]);
    // Per grade: the priced GRADE_1 sells, the unpriced GRADE_2 of the same crop does not.
    expect(rowsFor(items, ids.cropMixed)).toMatchObject([{ grade: 'GRADE_1', pricePerKg: '70.00' }]);
    expect(items.every((p) => p.pricePerKg !== '50.00')).toBe(true);
  });

  it('BR-283b: catalog search leaves out the unpriced product too', async () => {
    const res = await request(app).get('/v1/catalog/search').query({ q: tag, warehouseId: ids.wh, limit: 50 });
    expect(res.status).toBe(200);
    const items = res.body.items as Item[];
    expect(rowsFor(items, ids.cropNone)).toEqual([]);
    expect(rowsFor(items, ids.cropCeiling)).toMatchObject([{ pricePerKg: '77.00' }]);
    expect(rowsFor(items, ids.cropRetail)).toMatchObject([{ pricePerKg: '66.00' }]);
    expect(rowsFor(items, ids.cropMixed).map((p) => p.grade)).toEqual(['GRADE_1']);
  });

  it('BR-283c: featured products never include an unpriced product', async () => {
    const featured = await catalogRepo.getFeaturedProducts(pool, ids.wh);
    const byCrop = new Map(featured.map((r) => [r.crop_id, r.price_per_kg]));
    expect(byCrop.has(ids.cropNone)).toBe(false);
    expect(byCrop.get(ids.cropCeiling)).toBe('77.00');
    expect(byCrop.get(ids.cropRetail)).toBe('66.00');
  });

  it('BR-283d: product detail of an unpriced product is 404 like any unavailable product; priced ones show their price', async () => {
    const none = await request(app).get(`/v1/catalog/products/${ids.cropNone}`);
    expect(none.status).toBe(404);
    expect(none.body.code).toBe('NOT_FOUND');

    const ceiling = await request(app).get(`/v1/catalog/products/${ids.cropCeiling}`);
    expect(ceiling.status).toBe(200);
    expect(ceiling.body).toMatchObject({ pricePerKg: '77.00', availability: 'IN_STOCK' });

    const retail = await request(app).get(`/v1/catalog/products/${ids.cropRetail}`);
    expect(retail.status).toBe(200);
    expect(retail.body.pricePerKg).toBe('66.00');

    // The detail's variants list only the priced grade (BR-202 aggregate, same SQL).
    const mixed = await request(app).get(`/v1/catalog/products/${ids.cropMixed}`);
    expect(mixed.status).toBe(200);
    expect((mixed.body.variants as Array<{ grade: string; pricePerKg: string }>).map((v) => [v.grade, v.pricePerKg])).toEqual([
      ['GRADE_1', '70.00'],
    ]);
    expect(await catalogRepo.getProductById(pool, ids.cropMixed, 'GRADE_2')).toBeNull();
  });

  it('BR-283e: the cart price lookup returns no price (never 50.00) when there is neither a retail price nor a ceiling', async () => {
    expect((await cartRepo.findActiveRetailPrice(pool, ids.cropNone, 'GRADE_1'))?.price ?? null).toBeNull();
    expect((await cartRepo.findActiveRetailPrice(pool, ids.cropCeiling, 'GRADE_1'))?.price).toBe('77.00');
    expect((await cartRepo.findActiveRetailPrice(pool, ids.cropRetail, 'GRADE_1'))?.price).toBe('66.00');
  });

  async function heldFor(cropId: string, grade: string): Promise<{ lines: number; reserved: string }> {
    const lines = await pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM cart_items ci JOIN carts c ON c.id = ci.cart_id
        WHERE c.customer_id = $1 AND ci.crop_id = $2 AND ci.grade = $3::produce_grade`,
      [ids.cust, cropId, grade],
    );
    const alloc = await pool.query<{ reserved_qty: string }>(`SELECT reserved_qty::text FROM allocations WHERE id = $1`, [
      allocationOf[`${cropId}:${grade}`],
    ]);
    return { lines: lines.rows[0]!.n, reserved: alloc.rows[0]!.reserved_qty };
  }

  it('BR-283f: adding an unpriced product to the cart is refused (404 NOT_FOUND, meta.reason PRICE_NOT_SET) and nothing is written', async () => {
    const before = await heldFor(ids.cropNone, 'GRADE_1');
    const res = await request(app)
      .post('/v1/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ productId: ids.cropNone, grade: 'GRADE_1', qtyKg: '1.000', warehouseId: ids.wh });
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({ code: 'NOT_FOUND', meta: { reason: 'PRICE_NOT_SET' } });
    expect(await heldFor(ids.cropNone, 'GRADE_1')).toEqual(before);
    expect(before).toEqual({ lines: 0, reserved: '0.000' });

    // The same refusal on PUT /cart (replace), again with nothing reserved.
    const put = await request(app)
      .put('/v1/cart')
      .set('Authorization', `Bearer ${token}`)
      .send({ warehouseId: ids.wh, items: [{ productId: ids.cropNone, grade: 'GRADE_1', qtyKg: '1.000' }] });
    expect(put.status).toBe(404);
    expect(put.body).toMatchObject({ code: 'NOT_FOUND', meta: { reason: 'PRICE_NOT_SET' } });
    expect(await heldFor(ids.cropNone, 'GRADE_1')).toEqual({ lines: 0, reserved: '0.000' });
  });

  it('BR-283g: a ceiling-only product goes into the cart at the ceiling', async () => {
    await request(app).delete('/v1/cart').set('Authorization', `Bearer ${token}`);
    const res = await request(app)
      .post('/v1/cart/items')
      .set('Authorization', `Bearer ${token}`)
      .send({ productId: ids.cropCeiling, grade: 'GRADE_1', qtyKg: '1.000', warehouseId: ids.wh });
    expect(res.status).toBe(201);
    expect(res.body.items).toMatchObject([{ productId: ids.cropCeiling, unitPrice: '77.00', lineTotal: '77.00' }]);
    await request(app).delete('/v1/cart').set('Authorization', `Bearer ${token}`);
  });
});
