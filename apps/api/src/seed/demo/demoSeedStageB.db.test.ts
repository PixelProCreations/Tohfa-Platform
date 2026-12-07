/**
 * Demo seed, stage B (procurement -> inventory -> customer catalog). Runs only against a throwaway
 * `*_scratch_test` database: see testSupport.ts for why and how.
 */
import { beforeAll, expect, it } from 'vitest';
import { describeIfScratch, purgeHarnessOrphans } from './testSupport.js';

/** Every table stages A and B write to, directly or through a service they call. */
const TOUCHED_TABLES = [
  'users',
  'user_roles',
  'farmers',
  'farms',
  'farm_crops',
  'certifications',
  'farmer_bank_accounts',
  'wallets',
  'wallet_transactions',
  'crop_master',
  'fair_prices',
  'retail_prices',
  'produce_listings',
  'counter_offers',
  'purchase_orders',
  'goods_receipts',
  'quality_checks',
  'quality_check_items',
  'inventory_batches',
  'stock_ledger',
  'allocations',
  'stock_adjustments',
  'notifications',
  'audit_log',
  'idempotency_keys',
] as const;

describeIfScratch('demo seed stage B (scratch database only)', () => {
  beforeAll(async () => {
    const { runDemoSeed } = await import('./index.js');
    const { pool } = await import('../../db/pool.js');
    await purgeHarnessOrphans(pool);
    await runDemoSeed(pool, { log: () => undefined });
  }, 300_000);

  it('BR-07: every seeded listing/purchase price is at or below the fair-price ceiling', async () => {
    const { pool } = await import('../../db/pool.js');
    const { STAGE_B_LISTINGS } = await import('./stageB.data.js');
    const listings = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM produce_listings`);
    expect(listings.rows[0]!.n).toBeGreaterThanOrEqual(STAGE_B_LISTINGS.length);

    // The ceiling each price was checked against: the one in effect on the day the row was written.
    const ceilingFor = (alias: string, cropCol: string, gradeCol: string, dateExpr: string) => `
      (SELECT fp.ceiling_price FROM fair_prices fp
        WHERE fp.crop_id = ${alias}.${cropCol} AND fp.grade = ${alias}.${gradeCol}
          AND fp.effective_from <= ${dateExpr}
          AND (fp.effective_to IS NULL OR fp.effective_to >= ${dateExpr})
        ORDER BY fp.effective_from DESC LIMIT 1)`;

    const over = await pool.query<{ what: string; id: string; price: string; ceiling: string | null }>(
      `SELECT 'listing' AS what, l.id, l.price_per_kg::text AS price, c.ceiling_price::text AS ceiling
         FROM produce_listings l LEFT JOIN fair_prices c ON c.id = l.fair_price_id
        WHERE c.id IS NULL OR l.price_per_kg > c.ceiling_price
                           OR COALESCE(l.final_price_per_kg, 0) > c.ceiling_price
       UNION ALL
       SELECT 'counter_offer', co.id, co.price_per_kg::text, c.ceiling_price::text
         FROM counter_offers co JOIN produce_listings l ON l.id = co.listing_id
         LEFT JOIN fair_prices c ON c.id = l.fair_price_id
        WHERE c.id IS NULL OR co.price_per_kg > c.ceiling_price
       UNION ALL
       SELECT 'purchase_order', po.id, po.price_per_kg::text, c.ceiling_price::text
         FROM purchase_orders po JOIN produce_listings l ON l.id = po.listing_id
         LEFT JOIN fair_prices c ON c.id = l.fair_price_id
        WHERE c.id IS NULL OR po.price_per_kg > c.ceiling_price
       UNION ALL
       SELECT 'retail_price', rp.id, rp.price::text,
              (${ceilingFor('rp', 'crop_id', 'grade', 'rp.effective_from')})::text
         FROM retail_prices rp
        WHERE ${ceilingFor('rp', 'crop_id', 'grade', 'rp.effective_from')} IS NULL
           OR rp.price > ${ceilingFor('rp', 'crop_id', 'grade', 'rp.effective_from')}`,
    );
    expect(over.rows).toEqual([]);
  });

  it('BR-106/ledger: for every seeded batch qty_available equals the sum of its stock_ledger rows and no batch has stock without a ledger entry', async () => {
    const { pool } = await import('../../db/pool.js');
    const batches = await pool.query<{
      batch_code: string;
      qty_received: string;
      qty_available: string;
      ledger_sum: string;
      receipts: number;
      receipt_qty: string | null;
      has_grn: boolean;
    }>(
      `SELECT b.batch_code, b.qty_received::text, b.qty_available::text,
              COALESCE((SELECT SUM(sl.qty_delta) FROM stock_ledger sl WHERE sl.batch_id = b.id), 0)::numeric(12,3)::text AS ledger_sum,
              (SELECT count(*)::int FROM stock_ledger sl WHERE sl.batch_id = b.id AND sl.movement_type = 'RECEIPT') AS receipts,
              (SELECT SUM(sl.qty_delta) FROM stock_ledger sl WHERE sl.batch_id = b.id AND sl.movement_type = 'RECEIPT')::numeric(12,3)::text AS receipt_qty,
              b.goods_receipt_id IS NOT NULL AS has_grn
         FROM inventory_batches b`,
    );
    expect(batches.rows.length).toBeGreaterThanOrEqual(15);
    for (const b of batches.rows) {
      expect(b.qty_available, `${b.batch_code} cache = ledger`).toBe(b.ledger_sum);
      // Exactly one RECEIPT, for exactly what was received: a batch inserted already holding
      // stock AND given a receipt row (the 004 doubling bug) would show twice the quantity.
      expect(b.receipts, `${b.batch_code} has one RECEIPT`).toBe(1);
      expect(b.receipt_qty, `${b.batch_code} receipt = received`).toBe(b.qty_received);
      expect(b.has_grn, `${b.batch_code} comes from a goods receipt`).toBe(true);
    }
  });

  it('BR-16: customer catalog responses for the seeded products contain no farm-identifying fields', async () => {
    const { pool } = await import('../../db/pool.js');
    const { catalogService } = await import('../../modules/catalog/catalog.service.js');
    const { productSchema } = await import('../../modules/catalog/catalog.schema.js');
    const { STAGE_A_FARMERS } = await import('./stageA.data.js');

    const list = await catalogService.listProducts({ limit: 100, sort: 'NAME_ASC' });
    const items = (list as { items: unknown[] }).items;
    expect(items.length).toBeGreaterThan(0);
    const responses: unknown[] = [list];
    for (const item of items) {
      // Allow-list: the strict schema rejects any key it does not name.
      expect(() => productSchema.parse(item)).not.toThrow();
      responses.push(await catalogService.getProductById((item as { id: string }).id));
    }
    responses.push(await catalogService.searchCatalog({ q: 'a', limit: 100 }));
    const body = JSON.stringify(responses).toLowerCase();

    const terms = new Set<string>();
    for (const spec of STAGE_A_FARMERS) {
      for (const t of [spec.fullName, spec.village, spec.operationName, spec.mobile, spec.email, spec.addressLine1]) {
        terms.add(t.toLowerCase());
      }
      for (const loc of spec.locations) {
        terms.add(loc.label.toLowerCase());
        terms.add(loc.surveyNumber.toLowerCase());
        terms.add(String(loc.centroid.lat));
        terms.add(String(loc.centroid.lng));
      }
    }
    const ids = await pool.query<{ id: string }>(
      `SELECT id::text FROM farmers UNION ALL SELECT user_id::text FROM farmers
       UNION ALL SELECT id::text FROM farms UNION ALL SELECT tohfa_farmer_id FROM farmers
       UNION ALL SELECT id::text FROM produce_listings UNION ALL SELECT id::text FROM inventory_batches
       UNION ALL SELECT batch_code FROM inventory_batches`,
    );
    for (const row of ids.rows) terms.add(row.id.toLowerCase());
    for (const key of ['farmerid', 'farmid', 'farm_id', 'farmer_id', 'village', 'latitude', 'longitude', 'survey', 'fmb', 'boundary', 'centroid']) {
      terms.add(key);
    }
    for (const term of terms) {
      expect(body.includes(term), `catalog response contains "${term}"`).toBe(false);
    }
  });

  it('catalog completeness: at least 15 products in at least 4 categories, at least 1 low-stock and 1 out-of-stock', async () => {
    const { pool } = await import('../../db/pool.js');
    const { catalogService } = await import('../../modules/catalog/catalog.service.js');
    const list = (await catalogService.listProducts({ limit: 100, sort: 'NAME_ASC' })) as {
      items: Array<{ id: string; grade: string; categoryId: string; availableQty: string; pricePerKg: string; photos: string[] }>;
    };
    expect(list.items.length).toBeGreaterThanOrEqual(15);
    expect(new Set(list.items.map((p) => p.categoryId)).size).toBeGreaterThanOrEqual(4);
    for (const p of list.items) expect(p.photos.length).toBeGreaterThan(0);

    // Every listed product is priced by an active retail price, never by the ceiling or '50.00'.
    for (const p of list.items) {
      const rp = await pool.query<{ price: string }>(
        `SELECT price::text FROM retail_prices
          WHERE crop_id = $1 AND grade = $2::produce_grade AND effective_from <= CURRENT_DATE
            AND (effective_to IS NULL OR effective_to > CURRENT_DATE)
          ORDER BY effective_from DESC LIMIT 1`,
        [p.id, p.grade],
      );
      expect(rp.rows[0]?.price, `${p.id}/${p.grade} has a retail price`).toBe(p.pricePerKg);
    }

    // Low stock: the admin threshold comes from system_config, never a literal.
    const threshold = await pool.query<{ value: unknown }>(`SELECT value FROM system_config WHERE key = 'low_stock_threshold_kg'`);
    const lowStockKg = Number(threshold.rows[0]!.value);
    expect(Number.isFinite(lowStockKg)).toBe(true);
    expect(
      list.items.some((p) => Number(p.availableQty) < lowStockKg),
      `low stock below ${lowStockKg} kg in ${JSON.stringify(list.items.map((p) => p.availableQty))}`,
    ).toBe(true);

    // Out of stock: a crop x grade the catalog sells (active retail price) whose stock was taken
    // out through the ledger, so it is no longer listed.
    const listed = new Set(list.items.map((p) => `${p.id}/${p.grade}`));
    const depleted = await pool.query<{ crop_id: string; grade: string }>(
      `SELECT DISTINCT b.crop_id, b.grade::text AS grade
         FROM inventory_batches b
         JOIN retail_prices rp ON rp.crop_id = b.crop_id AND rp.grade = b.grade
        WHERE b.status = 'DEPLETED'
          AND EXISTS (SELECT 1 FROM stock_ledger sl WHERE sl.batch_id = b.id AND sl.movement_type = 'ADJUSTMENT')
          AND NOT EXISTS (SELECT 1 FROM inventory_batches o
                           WHERE o.crop_id = b.crop_id AND o.grade = b.grade AND o.qty_available > 0)`,
    );
    const outOfStock = depleted.rows.filter((r) => !listed.has(`${r.crop_id}/${r.grade}`));
    expect(outOfStock.length).toBeGreaterThanOrEqual(1);
  });

  it('stage B idempotency: running the whole seed twice yields identical row counts for every touched table', async () => {
    const { pool } = await import('../../db/pool.js');
    const { runDemoSeed } = await import('./index.js');
    const count = async (): Promise<Record<string, number>> => {
      const out: Record<string, number> = {};
      for (const table of TOUCHED_TABLES) {
        const res = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`);
        out[table] = res.rows[0]!.n;
      }
      return out;
    };
    const before = await count();
    await runDemoSeed(pool, { log: () => undefined });
    const after = await count();
    expect(after).toEqual(before);
  }, 300_000);

  it('allocation: ONLINE+LIVE_MARKET+RESERVE+BUFFER percentages come from allocation_config and sum to 100 for each batch allocation', async () => {
    const { pool } = await import('../../db/pool.js');
    const config = await pool.query<{ channel: string; percentage: string }>(
      `SELECT DISTINCT ON (channel) channel::text, percentage::text
         FROM allocation_config
        WHERE crop_id IS NULL AND warehouse_id IS NULL AND grade IS NULL AND effective_from <= CURRENT_DATE
        ORDER BY channel, effective_from DESC`,
    );
    const pct = new Map(config.rows.map((r) => [r.channel, Number(r.percentage)]));
    expect([...pct.keys()].sort()).toEqual(['BUFFER', 'LIVE_MARKET', 'ONLINE', 'RESERVE']);
    expect([...pct.values()].reduce((a, b) => a + b, 0)).toBe(100);

    const batches = await pool.query<{ id: string; batch_code: string; qty_received: string }>(
      `SELECT id, batch_code, qty_received::text FROM inventory_batches`,
    );
    expect(batches.rows.length).toBeGreaterThan(0);
    for (const b of batches.rows) {
      const rows = await pool.query<{ channel: string; allocated_qty: string }>(
        `SELECT channel::text, allocated_qty::text FROM allocations WHERE batch_id = $1`,
        [b.id],
      );
      expect(rows.rows.map((r) => r.channel).sort(), b.batch_code).toEqual(['BUFFER', 'LIVE_MARKET', 'ONLINE', 'RESERVE']);
      const grams = (kg: string) => Math.round(Number(kg) * 1000);
      const received = grams(b.qty_received);
      let floored = 0;
      for (const channel of ['ONLINE', 'LIVE_MARKET', 'RESERVE']) {
        const expected = Math.floor((received * pct.get(channel)!) / 100);
        floored += expected;
        expect(grams(rows.rows.find((r) => r.channel === channel)!.allocated_qty), `${b.batch_code} ${channel}`).toBe(expected);
      }
      // BR-12a: BUFFER takes its share plus the rounding remainder; the four add up to the batch.
      const buffer = grams(rows.rows.find((r) => r.channel === 'BUFFER')!.allocated_qty);
      expect(buffer).toBeGreaterThanOrEqual(Math.floor((received * pct.get('BUFFER')!) / 100));
      expect(floored + buffer, `${b.batch_code} allocations sum to the batch`).toBe(received);
    }
  });
});
