/**
 * BR-282g PostgreSQL integration test: "today" for a price window is the Asia/Kolkata day in every
 * reader (catalog, cart, sales), the same day pricing writes with (getTodayKolkata).
 *
 * Why a fake JS clock: the readers used to compare windows with CURRENT_DATE, the database
 * session's (UTC) day. Between 00:00 and 05:30 IST that is still yesterday, so a price starting
 * "today" was not served by the catalog/cart while the price writers already used today. Postgres'
 * clock cannot be faked, so the fix passes the India day as a bound parameter computed in JS, and
 * this test pins the JS clock to 02:00 IST (20:30 UTC the previous day) of a day a few days ahead.
 * Any reader still on a database clock then reads the wrong day and fails.
 */
import { afterEach, beforeAll, expect, it as vitestIt, vi } from 'vitest';
import type { PoolClient } from 'pg';
import type { pool as poolInstance } from '../../db/pool.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { ensureStandardUsers, insertCrop, insertFarmerWithPlot, requireDatabaseTables } from '../../test/dbFixtures.js';
import { catalogRepo } from '../catalog/catalog.repo.js';
import { cartRepo } from '../cart/cart.repo.js';
import { salesRepo } from '../sales/sales.repo.js';
import { getTodayKolkata } from './pricing.service.js';

function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

describeIfDatabase('BR-282g: price windows use the Asia/Kolkata day (PostgreSQL)', () => {
  let pool: typeof poolInstance;
  let ready = false;

  const it = (name: string, fn: () => Promise<void>) => {
    vitestIt(name, async (ctx) => {
      if (!ready) return ctx.skip();
      await fn();
    });
  };

  beforeAll(async () => {
    ready = await requireDatabaseTables(
      'fair_prices',
      'retail_prices',
      'crop_master',
      'inventory_batches',
      'allocations',
      'warehouses',
      'users',
    );
    if (!ready) return;
    ({ pool } = await import('../../db/pool.js'));
    await ensureStandardUsers(pool, 'userSuperAdmin');
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function withRollback<T>(fn: (tx: PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      return await fn(client);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  }

  it('BR-282g: at 02:00 IST a window starting today (IST) is served by catalog, cart and sales, not the one that ended yesterday', async () => {
    // A day a few days ahead of the real one, so no database clock (UTC or IST) can be on it.
    const today = addDays(getTodayKolkata(), 3);
    const yesterday = addDays(today, -1);

    await withRollback(async (tx) => {
      // Retail crop: open ceiling, retail A ended yesterday, retail B starts today.
      const retailCropId = await insertCrop(tx);
      const fpId = newId();
      await tx.query(
        `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, $2, 'GRADE_1', 150.00, $3::date - 10, $4)`,
        [fpId, retailCropId, today, IDS.userSuperAdmin],
      );
      await tx.query(
        `INSERT INTO retail_prices (crop_id, grade, price, fair_price_id, effective_from, effective_to, set_by)
         VALUES ($1, 'GRADE_1', 60.00, $2, $3::date - 10, $4::date, $5),
                ($1, 'GRADE_1', 80.00, $2, $3::date, NULL, $5)`,
        [retailCropId, fpId, today, yesterday, IDS.userSuperAdmin],
      );

      // Ceiling-only crop: ceiling A ended yesterday, ceiling B starts today.
      const ceilingCropId = await insertCrop(tx);
      await tx.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, effective_to, set_by)
         VALUES ($1, 'GRADE_1', 70.00, $2::date - 10, $3::date, $4),
                ($1, 'GRADE_1', 90.00, $2::date, NULL, $4)`,
        [ceilingCropId, today, yesterday, IDS.userSuperAdmin],
      );

      // ONLINE stock for both crops in one warehouse, so the catalog lists them.
      const { farmerId } = await insertFarmerWithPlot(tx);
      const whId = newId();
      await tx.query(`INSERT INTO warehouses (id, code, name, type) VALUES ($1, $2, 'BR282g WH', 'MAIN')`, [
        whId,
        `WH-282G-${whId.slice(0, 8)}`,
      ]);
      for (const cropId of [retailCropId, ceilingCropId]) {
        const batchId = newId();
        await tx.query(
          `INSERT INTO inventory_batches (id, batch_code, crop_id, grade, warehouse_id, source_farmer_id, qty_received, qty_available, cost_per_kg, status, received_on)
           VALUES ($1, $2, $3, 'GRADE_1', $4, $5, 50, 50, 40.00, 'ACTIVE', CURRENT_DATE)`,
          [batchId, `B282G-${batchId.slice(0, 8)}`, cropId, whId, farmerId],
        );
        await tx.query(
          `INSERT INTO allocations (batch_id, warehouse_id, channel, allocated_qty) VALUES ($1, $2, 'ONLINE', 50)`,
          [batchId, whId],
        );
      }

      // 02:00 IST on `today` is 20:30 UTC on `yesterday`. Only Date is faked: pg's timers stay real.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${yesterday}T20:30:00Z`));
      expect(getTodayKolkata()).toBe(today);
      expect(new Date().toISOString().slice(0, 10)).toBe(yesterday);

      const priceOf = (rows: Array<{ crop_id: string; price_per_kg: string }>, cropId: string) =>
        rows.find((r) => r.crop_id === cropId)?.price_per_kg;

      // Catalog: every reader.
      const list = await catalogRepo.listProducts(tx, { limit: 20, sort: 'NAME_ASC', warehouseId: whId });
      expect(priceOf(list.items, retailCropId)).toBe('80.00');
      expect(priceOf(list.items, ceilingCropId)).toBe('90.00');
      const search = await catalogRepo.searchProducts(tx, { q: 'Fixture Crop', limit: 100, warehouseId: whId });
      expect(priceOf(search.items, retailCropId)).toBe('80.00');
      expect(priceOf(search.items, ceilingCropId)).toBe('90.00');
      const featured = await catalogRepo.getFeaturedProducts(tx, whId);
      expect(priceOf(featured, retailCropId)).toBe('80.00');
      expect(priceOf(featured, ceilingCropId)).toBe('90.00');
      expect((await catalogRepo.getProductById(tx, retailCropId, 'GRADE_1'))?.price_per_kg).toBe('80.00');
      expect((await catalogRepo.listProductGrades!(tx, ceilingCropId))[0]?.price_per_kg).toBe('90.00');

      // Cart.
      expect((await cartRepo.findActiveRetailPrice(tx, retailCropId, 'GRADE_1'))?.price).toBe('80.00');
      expect((await cartRepo.findActiveRetailPrice(tx, ceilingCropId, 'GRADE_1'))?.price).toBe('90.00');

      // Sales.
      expect(await salesRepo.activePrice(tx, retailCropId, 'GRADE_1')).toBe('80.00');
      expect(await salesRepo.activePrice(tx, ceilingCropId, 'GRADE_1')).toBe('90.00');
    });
  });
});
