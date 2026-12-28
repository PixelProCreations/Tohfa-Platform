/**
 * BR-282 PostgreSQL integration tests:
 * effective_to is inclusive (`effective_to >= today`, the Asia/Kolkata day, BR-282g) across catalog, cart and sales readers.
 * Written test-first before S3 implementation.
 */
import { afterAll, beforeAll, expect, it as vitestIt } from 'vitest';
import type { PoolClient } from 'pg';
import type { pool as poolInstance } from '../../db/pool.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { ensureStandardUsers, insertCrop, insertFarmerWithPlot, requireDatabaseTables } from '../../test/dbFixtures.js';
import { catalogRepo } from '../catalog/catalog.repo.js';
import { cartRepo } from '../cart/cart.repo.js';
import { salesRepo } from '../sales/sales.repo.js';

describeIfDatabase('BR-282: inclusive effective_to window expiry (PostgreSQL)', () => {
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

  afterAll(async () => {
    // Nothing committed: every test runs inside an explicit ROLLBACK transaction.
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

  async function seedOnlineStock(tx: PoolClient, cropId: string) {
    const { farmerId } = await insertFarmerWithPlot(tx);
    const whId = newId();
    await tx.query(`INSERT INTO warehouses (id, code, name, type) VALUES ($1, $2, 'BR282 WH', 'MAIN')`, [
      whId,
      `WH-282-${whId.slice(0, 8)}`,
    ]);
    const batchId = newId();
    await tx.query(
      `INSERT INTO inventory_batches (id, batch_code, crop_id, grade, warehouse_id, source_farmer_id, qty_received, qty_available, cost_per_kg, status, received_on)
       VALUES ($1, $2, $3, 'GRADE_1', $4, $5, 50, 50, 40.00, 'ACTIVE', CURRENT_DATE)`,
      [batchId, `B282-${batchId.slice(0, 8)}`, cropId, whId, farmerId],
    );
    await tx.query(
      `INSERT INTO allocations (batch_id, warehouse_id, channel, allocated_qty)
       VALUES ($1, $2, 'ONLINE', 50)`,
      [batchId, whId],
    );
    return whId;
  }

  it('BR-282a: retail window closing TODAY (next starts tomorrow) is still used by catalog and cart today; tomorrow window is not used today', async () => {
    await withRollback(async (tx) => {
      const cropId = await insertCrop(tx);
      const whId = await seedOnlineStock(tx, cropId);

      // Fair price active from yesterday
      const fpId = newId();
      await tx.query(
        `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, $2, 'GRADE_1', 150.00, ((now() AT TIME ZONE 'Asia/Kolkata')::date - 10), $3)`,
        [fpId, cropId, IDS.userSuperAdmin],
      );
      // Closing retail window: effective_from = today-5, effective_to = today (IST)
      await tx.query(
        `INSERT INTO retail_prices (crop_id, grade, price, fair_price_id, effective_from, effective_to, set_by)
         VALUES ($1, 'GRADE_1', 112.00, $2, ((now() AT TIME ZONE 'Asia/Kolkata')::date - 5), (now() AT TIME ZONE 'Asia/Kolkata')::date, $3)`,
        [cropId, fpId, IDS.userSuperAdmin],
      );
      // Tomorrow scheduled retail window: effective_from = tomorrow (IST)
      await tx.query(
        `INSERT INTO retail_prices (crop_id, grade, price, fair_price_id, effective_from, effective_to, set_by)
         VALUES ($1, 'GRADE_1', 135.00, $2, ((now() AT TIME ZONE 'Asia/Kolkata')::date + 1), NULL, $3)`,
        [cropId, fpId, IDS.userSuperAdmin],
      );

      const list = await catalogRepo.listProducts(tx, { limit: 20, sort: 'NAME_ASC', warehouseId: whId });
      expect(list.items).toHaveLength(1);
      expect(list.items[0]!.price_per_kg).toBe('112.00');

      const detail = await catalogRepo.getProductById(tx, cropId, 'GRADE_1');
      expect(detail?.price_per_kg).toBe('112.00');

      const grades = await catalogRepo.listProductGrades!(tx, cropId);
      expect(grades[0]?.price_per_kg).toBe('112.00');

      const featured = await catalogRepo.getFeaturedProducts(tx, whId);
      expect(featured[0]?.price_per_kg).toBe('112.00');

      const cartPrice = await cartRepo.findActiveRetailPrice(tx, cropId, 'GRADE_1');
      expect(cartPrice?.price).toBe('112.00');
    });
  });

  it('BR-282b: fair-price ceiling closing TODAY (with no retail price) is used by catalog, cart, and sales PRICE_CTES today', async () => {
    await withRollback(async (tx) => {
      const cropId = await insertCrop(tx);
      const whId = await seedOnlineStock(tx, cropId);

      // Ceiling closing TODAY (effective_to = today, IST) + scheduled tomorrow ceiling
      await tx.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, effective_to, set_by)
         VALUES ($1, 'GRADE_1', 88.00, ((now() AT TIME ZONE 'Asia/Kolkata')::date - 5), (now() AT TIME ZONE 'Asia/Kolkata')::date, $2)`,
        [cropId, IDS.userSuperAdmin],
      );
      await tx.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, 'GRADE_1', 99.00, ((now() AT TIME ZONE 'Asia/Kolkata')::date + 1), $2)`,
        [cropId, IDS.userSuperAdmin],
      );

      const list = await catalogRepo.listProducts(tx, { limit: 20, sort: 'NAME_ASC', warehouseId: whId });
      expect(list.items[0]?.price_per_kg).toBe('88.00');

      const cartPrice = await cartRepo.findActiveRetailPrice(tx, cropId, 'GRADE_1');
      expect(cartPrice?.price).toBe('88.00');

      // sales.repo.ts uses Asia/Kolkata day ((now() AT TIME ZONE 'Asia/Kolkata')::date)
      const istCropId = await insertCrop(tx);
      await tx.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, effective_to, set_by)
         VALUES ($1, 'GRADE_1', 88.00, ((now() AT TIME ZONE 'Asia/Kolkata')::date - 5), (now() AT TIME ZONE 'Asia/Kolkata')::date, $2)`,
        [istCropId, IDS.userSuperAdmin],
      );
      await tx.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, 'GRADE_1', 99.00, ((now() AT TIME ZONE 'Asia/Kolkata')::date + 1), $2)`,
        [istCropId, IDS.userSuperAdmin],
      );

      const salePrice = await salesRepo.activePrice(tx, istCropId, 'GRADE_1');
      expect(salePrice).toBe('88.00');
    });
  });
});
