/**
 * BR-280 PostgreSQL integration tests:
 * - BR-280a: fair & retail rows join categoryId / categorySlug / categoryName
 * - BR-280b: categoryId filtering + unknown uuid returns empty list
 * - BR-280c: 45 ceilings across random crop UUIDs walked with limit=20 returns each row ONCE in name/grade/id order (plus retail + history)
 * - BR-280e: effectiveOn selects the window in force on that date
 * Written test-first before S1 implementation.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, expect, it as vitestIt } from 'vitest';
import type { PoolClient } from 'pg';
import type { pool as poolInstance } from '../../db/pool.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { ensureStandardUsers, requireDatabaseTables } from '../../test/dbFixtures.js';
import { pricingRepo } from './pricing.repo.js';

describeIfDatabase('BR-280: pricing list paging, categories & effectiveOn (PostgreSQL)', () => {
  let pool: typeof poolInstance;
  let ready = false;

  const it = (name: string, fn: () => Promise<void>) => {
    vitestIt(name, async (ctx) => {
      if (!ready) return ctx.skip();
      await fn();
    });
  };

  beforeAll(async () => {
    ready = await requireDatabaseTables('fair_prices', 'retail_prices', 'crop_master', 'categories', 'users');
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

  async function seedCategoryAndCrop(tx: PoolClient, catSlug: string, catName: string, cropName: string) {
    const catId = newId();
    await tx.query(
      `INSERT INTO categories (id, slug, name, sort_order, is_active) VALUES ($1, $2, $3, 99, true)`,
      [catId, `${catSlug}-${catId.slice(0, 8)}`, catName],
    );
    const cropId = newId();
    await tx.query(
      `INSERT INTO crop_master (id, slug, name, category_id, supported_grades)
       VALUES ($1, $2, $3, $4, ARRAY['GRADE_1','GRADE_2','GRADE_3']::produce_grade[])`,
      [cropId, `crop-${cropId.slice(0, 8)}`, cropName, catId],
    );
    return { catId, cropId, catSlug: `${catSlug}-${catId.slice(0, 8)}`, catName };
  }

  it('BR-280a / BR-280b: rows carry categoryId/categorySlug/categoryName; categoryId filters and unknown uuid returns empty', async () => {
    await withRollback(async (tx) => {
      const a = await seedCategoryAndCrop(tx, 'veg-br280', 'Veg Test', `AAA-${crypto.randomUUID().slice(0, 6)}`);
      const b = await seedCategoryAndCrop(tx, 'fruit-br280', 'Fruit Test', `AAB-${crypto.randomUUID().slice(0, 6)}`);

      const fpA = newId();
      await tx.query(
        `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, $2, 'GRADE_1', 100.00, '2026-10-01', $3)`,
        [fpA, a.cropId, IDS.userSuperAdmin],
      );
      await tx.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, 'GRADE_1', 200.00, '2026-10-01', $2)`,
        [b.cropId, IDS.userSuperAdmin],
      );
      await tx.query(
        `INSERT INTO retail_prices (crop_id, grade, price, fair_price_id, effective_from, set_by)
         VALUES ($1, 'GRADE_1', 95.00, $2, '2026-10-01', $3)`,
        [a.cropId, fpA, IDS.userSuperAdmin],
      );

      const fairPage = await pricingRepo.listFairPrices(tx, {
        categoryId: a.catId,
        effectiveOn: '2026-10-15',
        limit: 20,
      } as Parameters<typeof pricingRepo.listFairPrices>[1]);
      expect(fairPage.items).toHaveLength(1);
      expect(fairPage.items[0]).toMatchObject({
        crop_id: a.cropId,
        category_id: a.catId,
        category_slug: a.catSlug,
        category_name: 'Veg Test',
      });

      const retailPage = await pricingRepo.listRetailPrices(tx, {
        categoryId: a.catId,
        effectiveOn: '2026-10-15',
        limit: 20,
      } as Parameters<typeof pricingRepo.listRetailPrices>[1]);
      expect(retailPage.items).toHaveLength(1);
      expect(retailPage.items[0]).toMatchObject({
        crop_id: a.cropId,
        category_id: a.catId,
        category_slug: a.catSlug,
        category_name: 'Veg Test',
      });

      const unknownCat = newId();
      const emptyFair = await pricingRepo.listFairPrices(tx, {
        categoryId: unknownCat,
        effectiveOn: '2026-10-15',
        limit: 20,
      } as Parameters<typeof pricingRepo.listFairPrices>[1]);
      expect(emptyFair.items).toEqual([]);
      expect(emptyFair.hasMore).toBe(false);
    });
  });

  it('BR-280c: 45 ceilings across random UUID crops walked with limit=20 return every row exactly once in name/grade/id order (and retail + history)', async () => {
    await withRollback(async (tx) => {
      const catId = newId();
      await tx.query(`INSERT INTO categories (id, slug, name, sort_order) VALUES ($1, $2, 'BR280 Paging Cat', 99)`, [
        catId,
        `pg-${catId.slice(0, 8)}`,
      ]);

      // Create 15 crops × 3 grades = 45 fair_prices & 45 retail_prices with unsorted UUIDs
      // and deliberate tie-breaking across grades and shared crop names.
      const createdFairIds: string[] = [];
      const createdRetailIds: string[] = [];
      const firstCropId = newId();

      for (let i = 0; i < 15; i += 1) {
        const cropId = i === 0 ? firstCropId : newId();
        const cropName = `BR280 Crop ${String(14 - i).padStart(2, '0')}`;
        await tx.query(`INSERT INTO crop_master (id, slug, name, category_id) VALUES ($1, $2, $3, $4)`, [
          cropId,
          `pg-crop-${i}-${cropId.slice(0, 8)}`,
          cropName,
          catId,
        ]);

        for (const grade of ['GRADE_1', 'GRADE_2', 'GRADE_3'] as const) {
          const fpId = newId();
          await tx.query(
            `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by)
             VALUES ($1, $2, $3::produce_grade, 100.00, '2026-10-01', $4)`,
            [fpId, cropId, grade, IDS.userSuperAdmin],
          );
          createdFairIds.push(fpId);

          const rpId = newId();
          await tx.query(
            `INSERT INTO retail_prices (id, crop_id, grade, price, fair_price_id, effective_from, set_by)
             VALUES ($1, $2, $3::produce_grade, 90.00, $4, '2026-10-01', $5)`,
            [rpId, cropId, grade, fpId, IDS.userSuperAdmin],
          );
          createdRetailIds.push(rpId);
        }
      }

      // Walk all fair prices filtered by categoryId with limit=20 -> 20, 20, 5 (45 unique, 0 duplicates)
      const collectedFair: string[] = [];
      const fairOrderKeys: string[] = [];
      let cursor: string | undefined;
      for (let guard = 0; guard < 10; guard += 1) {
        const page = await pricingRepo.listFairPrices(tx, {
          categoryId: catId,
          effectiveOn: '2026-10-15',
          limit: 20,
          ...(cursor ? { cursor } : {}),
        } as Parameters<typeof pricingRepo.listFairPrices>[1]);
        for (const row of page.items) {
          collectedFair.push(row.id);
          fairOrderKeys.push(`${row.crop_name}|${row.grade}`);
        }
        if (!page.hasMore) break;
        cursor = page.nextCursor ?? undefined;
      }
      expect(collectedFair).toHaveLength(45);
      expect(new Set(collectedFair)).toEqual(new Set(createdFairIds));
      const sortedKeys = [...fairOrderKeys].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
      expect(fairOrderKeys).toEqual(sortedKeys);

      // Same 45-row check for retail prices
      const collectedRetail: string[] = [];
      cursor = undefined;
      for (let guard = 0; guard < 10; guard += 1) {
        const page = await pricingRepo.listRetailPrices(tx, {
          categoryId: catId,
          effectiveOn: '2026-10-15',
          limit: 20,
          ...(cursor ? { cursor } : {}),
        } as Parameters<typeof pricingRepo.listRetailPrices>[1]);
        collectedRetail.push(...page.items.map((r) => r.id));
        if (!page.hasMore) break;
        cursor = page.nextCursor ?? undefined;
      }
      expect(collectedRetail).toHaveLength(45);
      expect(new Set(collectedRetail)).toEqual(new Set(createdRetailIds));
    });
  });

  it('BR-280c: history paging walks 25 windows on one crop with limit=10 returning every row once', async () => {
    await withRollback(async (tx) => {
      const crop = await seedCategoryAndCrop(tx, 'hist-cat', 'Hist Cat', 'Hist Crop');
      const inserted: string[] = [];
      for (let i = 0; i < 25; i += 1) {
        const id = newId();
        const start = new Date(Date.UTC(2025, 0, 1 + i * 3));
        const end = new Date(Date.UTC(2025, 0, 2 + i * 3));
        const fromStr = start.toISOString().slice(0, 10);
        const toStr = end.toISOString().slice(0, 10);
        await tx.query(
          `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, effective_to, set_by)
           VALUES ($1, $2, 'GRADE_1', 75.00, $3::date, $4::date, $5)`,
          [id, crop.cropId, fromStr, toStr, IDS.userSuperAdmin],
        );
        inserted.push(id);
      }

      const collected: string[] = [];
      let cursor: string | undefined;
      for (let guard = 0; guard < 10; guard += 1) {
        const page = await pricingRepo.getFairPriceHistory(tx, {
          cropId: crop.cropId,
          grade: 'GRADE_1',
          limit: 10,
          ...(cursor ? { cursor } : {}),
        });
        collected.push(...page.items.map((r) => r.id));
        if (!page.hasMore) break;
        cursor = page.nextCursor ?? undefined;
      }

      expect(collected).toHaveLength(25);
      expect(new Set(collected)).toEqual(new Set(inserted));
    });
  });

  it('BR-280e: effectiveOn selects the window in force on that date', async () => {
    await withRollback(async (tx) => {
      const crop = await seedCategoryAndCrop(tx, 'eff-cat', 'Eff Cat', 'Eff Crop');
      const oldId = newId();
      const newIdRow = newId();
      await tx.query(
        `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, effective_to, set_by)
         VALUES ($1, $2, 'GRADE_1', 50.00, '2026-09-01', '2026-09-30', $3)`,
        [oldId, crop.cropId, IDS.userSuperAdmin],
      );
      await tx.query(
        `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, effective_to, set_by)
         VALUES ($1, $2, 'GRADE_1', 80.00, '2026-10-01', NULL, $3)`,
        [newIdRow, crop.cropId, IDS.userSuperAdmin],
      );

      const sept = await pricingRepo.listFairPrices(tx, { cropId: crop.cropId, effectiveOn: '2026-09-15', limit: 20 });
      expect(sept.items.map((r) => r.id)).toEqual([oldId]);

      const oct = await pricingRepo.listFairPrices(tx, { cropId: crop.cropId, effectiveOn: '2026-10-01', limit: 20 });
      expect(oct.items.map((r) => r.id)).toEqual([newIdRow]);
    });
  });
});
