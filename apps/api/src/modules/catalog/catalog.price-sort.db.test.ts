/**
 * BR-283i PostgreSQL integration test: the catalog's PRICE_ASC / PRICE_DESC sorts compare the
 * customer price as a NUMBER. The price column is selected as text (COALESCE(rp.price::text,
 * fp.ceiling_price::text), so the API keeps returning '50.00'), and ordering by that text alias
 * put '100.00' before '50.00' before '9.50'.
 *
 * Written test-first: against `ORDER BY price_per_kg` (the text alias) every assertion below fails.
 *
 * Everything runs on one client inside a transaction that is rolled back, and the stock sits in a
 * warehouse of its own (the warehouseId filter), so no other row can land between ours.
 */
import { afterAll, beforeAll, expect, it as vitestIt } from 'vitest';
import type { PoolClient } from 'pg';
import type { pool as poolInstance } from '../../db/pool.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { ensureStandardUsers, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { catalogRepo } from './catalog.repo.js';
import type { ListProductsQuery } from './catalog.schema.js';

describeIfDatabase('BR-283i: numeric price sort (PostgreSQL)', () => {
  let pool: typeof poolInstance;
  let client: PoolClient | null = null;
  let ready = false;
  const rand = Math.floor(100000 + Math.random() * 900000);
  const tag = `PriceSort283x${rand}`;
  const ids = { wh: newId(), fu: newId(), farmer: newId(), cheap: newId(), mid: newId(), dear: newId() };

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
    );
    if (!ready) return;
    ({ pool } = await import('../../db/pool.js'));
    await requireTestDatabaseName(pool);
    // Committed on purpose: the standard users are shared, idempotent fixtures (set_by below).
    await ensureStandardUsers(pool, 'userSuperAdmin');

    client = await pool.connect();
    await client.query('BEGIN');
    const db = client;

    await db.query(
      `INSERT INTO warehouses (id, code, name, type, address, city, pincode, is_market_open)
       VALUES ($1, $2, 'BR283i WH', 'MAIN', '1 Sort Rd', 'Coonoor', '643101', true)`,
      [ids.wh, `WH-283i-${rand}`],
    );
    await db.query(`INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'BR283i Farmer', 'FARMER', 'ACTIVE')`, [
      ids.fu,
      `+919666${rand}`,
    ]);
    await db.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, application_status) VALUES ($1, $2, $3, 'APPROVED')`,
      [ids.farmer, ids.fu, `FARM-283i-${rand}`],
    );
    const cat = await db.query<{ id: string }>(`SELECT id FROM categories WHERE is_active LIMIT 1`);

    // Names chosen so name order (A, B, C), text-price order (A, C, B) and numeric-price order
    // (B, C, A) all differ: a sort on the wrong key cannot pass by coincidence.
    const crops: Array<[string, string]> = [
      [ids.dear, 'A'],
      [ids.cheap, 'B'],
      [ids.mid, 'C'],
    ];
    for (const [crop, suffix] of crops) {
      await db.query(`INSERT INTO crop_master (id, category_id, slug, name) VALUES ($1, $2, $3, $4)`, [
        crop,
        cat.rows[0]!.id,
        `${tag.toLowerCase()}-${suffix.toLowerCase()}`,
        `${tag} ${suffix}`,
      ]);
      const batch = newId();
      await db.query(
        `INSERT INTO inventory_batches (id, batch_code, warehouse_id, crop_id, grade, source_farmer_id, qty_received, qty_available, status)
         VALUES ($1, $2, $3, $4, 'GRADE_1', $5, 100.000, 100.000, 'ACTIVE')`,
        [batch, `B283i-${batch.slice(0, 8)}`, ids.wh, crop, ids.farmer],
      );
      await db.query(
        `INSERT INTO allocations (id, batch_id, warehouse_id, channel, allocated_qty, consumed_qty, reserved_qty)
         VALUES ($1, $2, $3, 'ONLINE', 50.000, 0, 0)`,
        [newId(), batch, ids.wh],
      );
    }

    // Both arms of the BR-283 price: cheap and dear are ceiling-only, mid has a retail price.
    const ceilings: Array<[string, string]> = [
      [ids.cheap, '9.50'],
      [ids.mid, '60.00'],
      [ids.dear, '100.00'],
    ];
    for (const [crop, price] of ceilings) {
      await db.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, 'GRADE_1', $2::numeric, ${IST_YESTERDAY}, $3)`,
        [crop, price, IDS.userSuperAdmin],
      );
    }
    await db.query(
      `INSERT INTO retail_prices (crop_id, grade, price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 50.00, ${IST_YESTERDAY}, $2)`,
      [ids.mid, IDS.userSuperAdmin],
    );
  });

  afterAll(async () => {
    if (client) {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  const query = (sort: ListProductsQuery['sort'], limit: number, cursor?: string): ListProductsQuery => ({
    sort,
    limit,
    warehouseId: ids.wh,
    ...(cursor !== undefined ? { cursor } : {}),
  });

  /** Walks every page via nextCursor; returns the prices in page order and the page count. */
  async function walk(sort: ListProductsQuery['sort'], limit: number): Promise<{ prices: string[]; pages: number }> {
    const prices: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    for (;;) {
      const page = await catalogRepo.listProducts(client!, query(sort, limit, cursor));
      pages += 1;
      prices.push(...page.items.map((r) => r.price_per_kg));
      expect(page.hasMore).toBe(page.nextCursor !== null);
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
      if (pages > 10) throw new Error('pagination did not terminate');
    }
    return { prices, pages };
  }

  it('BR-283i: price sort is numeric, ascending is 9.50, 50.00, 100.00 (not text order)', async () => {
    const page = await catalogRepo.listProducts(client!, query('PRICE_ASC', 50));
    expect(page.items.map((r) => r.price_per_kg)).toEqual(['9.50', '50.00', '100.00']);
    expect(page.items.map((r) => r.crop_id)).toEqual([ids.cheap, ids.mid, ids.dear]);
    expect(page.hasMore).toBe(false);
  });

  it('BR-283i: price sort is numeric, descending is 100.00, 50.00, 9.50', async () => {
    const page = await catalogRepo.listProducts(client!, query('PRICE_DESC', 50));
    expect(page.items.map((r) => r.price_per_kg)).toEqual(['100.00', '50.00', '9.50']);
    expect(page.items.map((r) => r.crop_id)).toEqual([ids.dear, ids.mid, ids.cheap]);
  });

  it('BR-283i: price sort is numeric across pages, the cursor walks every product once in order', async () => {
    for (const limit of [1, 2]) {
      const asc = await walk('PRICE_ASC', limit);
      expect(asc.prices).toEqual(['9.50', '50.00', '100.00']);
      expect(asc.pages).toBe(Math.ceil(3 / limit));
      const desc = await walk('PRICE_DESC', limit);
      expect(desc.prices).toEqual(['100.00', '50.00', '9.50']);
      expect(desc.pages).toBe(Math.ceil(3 / limit));
    }
  });
});
