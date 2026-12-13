/**
 * BR-282c / BR-282d / BR-282e: One-day price windows (effective_to = effective_from).
 * Written test-first before migration 0241_price_window_inclusive_end.sql.
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, expect, it as vitestIt } from 'vitest';
import request from 'supertest';
import type { pool as poolInstance } from '../../db/pool.js';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import {
  ensureStandardUsers,
  insertFarmerWithPlot,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { getTodayKolkata } from './pricing.service.js';
import { catalogRepo } from '../catalog/catalog.repo.js';

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

describeIfDatabase('BR-282: one-day price windows & next-day updates (PostgreSQL + HTTP)', () => {
  let pool: typeof poolInstance;
  let ready = false;
  const app = createApp();
  const today = getTodayKolkata();
  const tomorrow = addDays(today, 1);
  const superToken = signAccessToken({
    sub: IDS.userSuperAdmin,
    roles: [{ code: 'SUPER_ADMIN' }],
    farmerId: null,
    customerId: null,
  });

  const createdCrops: string[] = [];
  const createdCats: string[] = [];
  const createdWhs: string[] = [];
  const createdFarmerUserIds: string[] = [];
  const createdFarmerIds: string[] = [];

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
      'categories',
      'inventory_batches',
      'allocations',
      'warehouses',
      'users',
    );
    if (!ready) return;
    ({ pool } = await import('../../db/pool.js'));
    await requireTestDatabaseName(pool);
    await ensureStandardUsers(pool, 'userSuperAdmin');
  });

  afterAll(async () => {
    if (!ready) return;
    await pool.query('SET session_replication_role = replica');
    try {
      if (createdWhs.length > 0) {
        await pool.query('DELETE FROM allocations WHERE warehouse_id = ANY($1::uuid[])', [createdWhs]);
        await pool.query('DELETE FROM stock_ledger WHERE warehouse_id = ANY($1::uuid[])', [createdWhs]);
        await pool.query('DELETE FROM inventory_batches WHERE warehouse_id = ANY($1::uuid[])', [createdWhs]);
        await pool.query('DELETE FROM warehouses WHERE id = ANY($1::uuid[])', [createdWhs]);
      }
      if (createdCrops.length > 0) {
        await pool.query('DELETE FROM retail_prices WHERE crop_id = ANY($1::uuid[])', [createdCrops]);
        await pool.query('DELETE FROM fair_prices WHERE crop_id = ANY($1::uuid[])', [createdCrops]);
        await pool.query('DELETE FROM crop_master WHERE id = ANY($1::uuid[])', [createdCrops]);
      }
      if (createdCats.length > 0) {
        await pool.query('DELETE FROM categories WHERE id = ANY($1::uuid[])', [createdCats]);
      }
      if (createdFarmerIds.length > 0) {
        await pool.query('DELETE FROM plots WHERE farm_id IN (SELECT id FROM farms WHERE farmer_id = ANY($1::uuid[]))', [
          createdFarmerIds,
        ]);
        await pool.query('DELETE FROM farms WHERE farmer_id = ANY($1::uuid[])', [createdFarmerIds]);
        await pool.query('DELETE FROM farmers WHERE id = ANY($1::uuid[])', [createdFarmerIds]);
      }
      if (createdFarmerUserIds.length > 0) {
        await pool.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [createdFarmerUserIds]);
      }
    } finally {
      await pool.query('SET session_replication_role = DEFAULT');
    }
  });

  async function makeCrop(name: string): Promise<string> {
    const catId = newId();
    await pool.query(`INSERT INTO categories (id, slug, name, sort_order) VALUES ($1, $2, $3, 99)`, [
      catId,
      `oneday-${catId.slice(0, 8)}`,
      'OneDay Cat',
    ]);
    createdCats.push(catId);
    const cropId = newId();
    await pool.query(
      `INSERT INTO crop_master (id, slug, name, category_id, is_active, supported_grades)
       VALUES ($1, $2, $3, $4, true, ARRAY['GRADE_1', 'GRADE_2', 'GRADE_3']::produce_grade[])`,
      [cropId, `crop-${cropId.slice(0, 8)}`, name, catId],
    );
    createdCrops.push(cropId);
    return cropId;
  }

  it('BR-282c (single): ceiling A starts today, POST /fair-prices effectiveFrom=tomorrow returns 201 and A closes with effective_to=today', async () => {
    const cropId = await makeCrop('OneDay Single');

    const first = await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId, grade: 'GRADE_1', ceilingPrice: '100.00', frequency: 'DAILY', effectiveFrom: today });
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId, grade: 'GRADE_1', ceilingPrice: '110.00', frequency: 'DAILY', effectiveFrom: tomorrow });
    expect(second.status).toBe(201);
    expect(second.body.effectiveFrom).toBe(tomorrow);
    expect(second.body.effectiveTo).toBeNull();

    const rows = await pool.query<{ id: string; effective_from: string; effective_to: string | null }>(
      `SELECT id, effective_from::text AS effective_from, effective_to::text AS effective_to
         FROM fair_prices WHERE crop_id = $1 AND grade = 'GRADE_1' ORDER BY effective_from`,
      [cropId],
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows[0]!.effective_from).toBe(today);
    expect(rows.rows[0]!.effective_to).toBe(today);
    expect(rows.rows[1]!.effective_from).toBe(tomorrow);
    expect(rows.rows[1]!.effective_to).toBeNull();
  });

  it('BR-282c (bulk): apply today then apply tomorrow via POST /fair-prices/bulk returns 200', async () => {
    const cropId = await makeCrop('OneDay Bulk');

    const apply1 = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        mode: 'MANUAL',
        items: [{ cropId, grade: 'GRADE_1', ceilingPrice: '100.00', frequency: 'WEEKLY', effectiveFrom: today }],
      });
    expect(apply1.status).toBe(200);

    const apply2 = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        mode: 'MANUAL',
        items: [
          {
            cropId,
            grade: 'GRADE_1',
            ceilingPrice: '105.00',
            frequency: 'WEEKLY',
            effectiveFrom: tomorrow,
            basisFairPriceId: apply1.body.items[0].id,
            source: 'MANUAL',
          },
        ],
      });
    expect(apply2.status).toBe(200);
    expect(apply2.body.applied).toBe(1);
  });

  it('BR-282d (retail): retail R starts today under open ceiling, POST /retail-prices tomorrow returns 201 and R ends today; duplicate today is 409', async () => {
    const cropId = await makeCrop('OneDay Retail');

    const fpRes = await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId, grade: 'GRADE_1', ceilingPrice: '150.00', frequency: 'WEEKLY', effectiveFrom: today });
    expect(fpRes.status).toBe(201);

    const r1 = await request(app)
      .post('/v1/retail-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId, grade: 'GRADE_1', price: '120.00', gstInclusive: true, effectiveFrom: today });
    expect(r1.status).toBe(201);

    // Duplicate same-date retail returns 409 CONFLICT, never 500
    const dupSame = await request(app)
      .post('/v1/retail-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId, grade: 'GRADE_1', price: '125.00', gstInclusive: true, effectiveFrom: today });
    expect(dupSame.status).toBe(409);

    const r2 = await request(app)
      .post('/v1/retail-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId, grade: 'GRADE_1', price: '130.00', gstInclusive: true, effectiveFrom: tomorrow });
    expect(r2.status).toBe(201);

    const rpRows = await pool.query<{ effective_from: string; effective_to: string | null }>(
      `SELECT effective_from::text AS effective_from, effective_to::text AS effective_to
         FROM retail_prices WHERE crop_id = $1 AND grade = 'GRADE_1' ORDER BY effective_from`,
      [cropId],
    );
    expect(rpRows.rows).toEqual([
      { effective_from: today, effective_to: today },
      { effective_from: tomorrow, effective_to: null },
    ]);
  });

  it('BR-282e: after BR-282c one-day close, effectiveOn=today returns A, effectiveOn=tomorrow returns B, and catalog fallback price today is A', async () => {
    const cropId = await makeCrop('OneDay Readers');
    const client = await pool.connect();
    let whId = '';
    try {
      const { farmerId, userId } = await insertFarmerWithPlot(client);
      createdFarmerIds.push(farmerId);
      createdFarmerUserIds.push(userId);
      whId = newId();
      await client.query(`INSERT INTO warehouses (id, code, name, type) VALUES ($1, $2, 'OneDay WH', 'MAIN')`, [
        whId,
        `WH-OD-${whId.slice(0, 8)}`,
      ]);
      createdWhs.push(whId);
      const batchId = newId();
      await client.query(
        `INSERT INTO inventory_batches (id, batch_code, crop_id, grade, warehouse_id, source_farmer_id, qty_received, qty_available, cost_per_kg, status, received_on)
         VALUES ($1, $2, $3, 'GRADE_1', $4, $5, 20, 20, 40.00, 'ACTIVE', CURRENT_DATE)`,
        [batchId, `B-OD-${batchId.slice(0, 8)}`, cropId, whId, farmerId],
      );
      await client.query(
        `INSERT INTO allocations (batch_id, warehouse_id, channel, allocated_qty) VALUES ($1, $2, 'ONLINE', 20)`,
        [batchId, whId],
      );
    } finally {
      client.release();
    }

    await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId, grade: 'GRADE_1', ceilingPrice: '90.00', frequency: 'DAILY', effectiveFrom: today });

    await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId, grade: 'GRADE_1', ceilingPrice: '115.00', frequency: 'DAILY', effectiveFrom: tomorrow });

    const listToday = await request(app)
      .get(`/v1/fair-prices?cropId=${cropId}&effectiveOn=${today}`)
      .set('Authorization', `Bearer ${superToken}`);
    expect(listToday.status).toBe(200);
    expect(listToday.body.items).toHaveLength(1);
    expect(listToday.body.items[0].ceilingPrice).toBe('90.00');

    const listTomorrow = await request(app)
      .get(`/v1/fair-prices?cropId=${cropId}&effectiveOn=${tomorrow}`)
      .set('Authorization', `Bearer ${superToken}`);
    expect(listTomorrow.status).toBe(200);
    expect(listTomorrow.body.items).toHaveLength(1);
    expect(listTomorrow.body.items[0].ceilingPrice).toBe('115.00');

    const catalog = await catalogRepo.listProducts(pool, { limit: 20, sort: 'NAME_ASC', warehouseId: whId });
    expect(catalog.items).toHaveLength(1);
    expect(catalog.items[0]!.price_per_kg).toBe('90.00');
  });

  it('BR-282c / BR-281e: same-day starts today -> 409 (SAME_DATE_EXISTS in bulk / CONFLICT in single); scheduled tomorrow -> 409 (SCHEDULED_CONFLICT in bulk / CONFLICT in single)', async () => {
    const cropSame = await makeCrop('SameDay Conflict');
    const c1 = await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId: cropSame, grade: 'GRADE_1', ceilingPrice: '100.00', frequency: 'WEEKLY', effectiveFrom: today });
    expect(c1.status).toBe(201);

    const singleSame = await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId: cropSame, grade: 'GRADE_1', ceilingPrice: '105.00', frequency: 'WEEKLY', effectiveFrom: today });
    expect(singleSame.status).toBe(409);

    const bulkSame = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        mode: 'MANUAL',
        items: [{ cropId: cropSame, grade: 'GRADE_1', ceilingPrice: '105.00', frequency: 'WEEKLY', effectiveFrom: today }],
      });
    expect(bulkSame.status).toBe(409);
    expect(bulkSame.body.meta?.reason).toBe('SAME_DATE_EXISTS');

    const cropSched = await makeCrop('Scheduled Tomorrow Conflict');
    const s1 = await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId: cropSched, grade: 'GRADE_1', ceilingPrice: '100.00', frequency: 'WEEKLY', effectiveFrom: tomorrow });
    expect(s1.status).toBe(201);

    const singleSched = await request(app)
      .post('/v1/fair-prices')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ cropId: cropSched, grade: 'GRADE_1', ceilingPrice: '98.00', frequency: 'WEEKLY', effectiveFrom: today });
    expect(singleSched.status).toBe(409);

    const bulkSched = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        mode: 'MANUAL',
        items: [{ cropId: cropSched, grade: 'GRADE_1', ceilingPrice: '98.00', frequency: 'WEEKLY', effectiveFrom: today }],
      });
    expect(bulkSched.status).toBe(409);
    expect(bulkSched.body.meta?.reason).toBe('SCHEDULED_CONFLICT');
  });
});
