/**
 * BR-281 PostgreSQL + HTTP integration tests:
 * - S2.2 migration 0240 Up/Down + BR-281h system_config overrides & D19 editable key validation
 * - S2.3 BR-281b/c/d preview rows, rounding, NO_BASIS, conflicts, retailAbove, listingsAbove, customerPriceFollows
 * - S2.4 BR-281e/f/g & BR-09b apply atomicity, same-day 409 (not 500), scheduled 409, stale basis 409,
 *   PERCENT mismatch 422, affectedRetailPrices, before/after audit + batch summary row, idempotency replay
 * Written test-first before S2 implementation.
 */
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it as vitestIt } from 'vitest';
import request from 'supertest';
import type { PoolClient } from 'pg';
import type { pool as poolInstance } from '../../db/pool.js';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import {
  ensureStandardUsers,
  insertFarmerWithPlot,
  plantFarmCrop,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { getTodayKolkata } from './pricing.service.js';

function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

const MIGRATIONS_DIR = join(process.cwd(), '..', '..', 'db', 'migrations');

describeIfDatabase('BR-281: bulk pricing preview & apply (PostgreSQL + HTTP)', () => {
  let pool: typeof poolInstance;
  let ready = false;
  const app = createApp();
  const today = getTodayKolkata();
  const nextWeek = addDays(today, 7);

  const superToken = signAccessToken({
    sub: IDS.userSuperAdmin,
    roles: [{ code: 'SUPER_ADMIN' }],
    farmerId: null,
    customerId: null,
  });

  const createdCrops: string[] = [];
  const createdCats: string[] = [];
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
      'produce_listings',
      'system_config',
      'audit_log',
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
      if (createdCrops.length > 0) {
        await pool.query('DELETE FROM produce_listings WHERE crop_id = ANY($1::uuid[])', [createdCrops]);
        await pool.query('DELETE FROM retail_prices WHERE crop_id = ANY($1::uuid[])', [createdCrops]);
        await pool.query('DELETE FROM fair_prices WHERE crop_id = ANY($1::uuid[])', [createdCrops]);
        await pool.query('DELETE FROM farm_crops WHERE crop_id = ANY($1::uuid[])', [createdCrops]);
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

  async function makeCategory(slug: string, name: string, sortOrder: number) {
    const id = newId();
    await pool.query(`INSERT INTO categories (id, slug, name, sort_order) VALUES ($1, $2, $3, $4)`, [
      id,
      `${slug}-${id.slice(0, 8)}`,
      name,
      sortOrder,
    ]);
    createdCats.push(id);
    return id;
  }

  async function makeCrop(
    catId: string,
    name: string,
    opts: { supportedGrades?: ('GRADE_1' | 'GRADE_2' | 'GRADE_3')[]; isActive?: boolean } = {},
  ) {
    const id = newId();
    const grades = opts.supportedGrades ?? ['GRADE_1', 'GRADE_2'];
    await pool.query(
      `INSERT INTO crop_master (id, slug, name, category_id, supported_grades, is_active)
       VALUES ($1, $2, $3, $4, $5::produce_grade[], $6)`,
      [id, `crop-${id.slice(0, 8)}`, name, catId, grades, opts.isActive ?? true],
    );
    createdCrops.push(id);
    return id;
  }

  it('S2.2: migration 0240 Up/Down/Up seeds pricing.bulk_* keys cleanly inside a rolled-back transaction', async () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, '0240_pricing_bulk_config.sql'), 'utf8');
    const up = sql.split('-- +migrate Down')[0]!;
    const down = sql.split('-- +migrate Down')[1]!;

    await withRollback(async (tx) => {
      await tx.query(down);
      const afterDown = await tx.query(`SELECT key FROM system_config WHERE key LIKE 'pricing.bulk_%'`);
      expect(afterDown.rows).toHaveLength(0);
      await tx.query(up);
      const afterUp = await tx.query<{ key: string; value: number }>(
        `SELECT key, value FROM system_config WHERE key LIKE 'pricing.bulk_%' ORDER BY key`,
      );
      expect(afterUp.rows.map((r: { key: string; value: number }) => [r.key, r.value])).toEqual([
        ['pricing.bulk_max_decrease_pct', 50],
        ['pricing.bulk_max_increase_pct', 100],
        ['pricing.bulk_rounding_paise', 100],
      ]);
    });
  });

  it('BR-281b / BR-281c / BR-281d: preview filters active crops x supportedGrades, computes rounded prices, flags NO_BASIS / SAME_DATE_EXISTS / SCHEDULED_CONFLICT / retailAbove / listingsAbove / customerPriceFollows', async () => {
    const catA = await makeCategory('bulk-cat-a', 'Bulk Cat A', 10);
    const catB = await makeCategory('bulk-cat-b', 'Bulk Cat B', 20);

    const cropActive = await makeCrop(catA, 'AA Preview Active Crop', { supportedGrades: ['GRADE_1', 'GRADE_2'] });
    const cropSameDay = await makeCrop(catA, 'AB Preview SameDay Crop', { supportedGrades: ['GRADE_1'] });
    const cropScheduled = await makeCrop(catA, 'AC Preview Sched Crop', { supportedGrades: ['GRADE_1'] });
    await makeCrop(catA, 'AD Preview Inactive Crop', { supportedGrades: ['GRADE_1'], isActive: false });
    await makeCrop(catB, 'AE Preview Other Cat', { supportedGrades: ['GRADE_1'] });

    // cropActive GRADE_1 has ceiling 110.00 (effective yesterday) -> +5% @ 100 = 116.00;
    // PLUS a retail price of 115.00? Wait: lower it to verify retailAbove, OR check with -10%:
    // Let's seed retail = 110.00 on GRADE_1, and preview -10% -> new ceiling 99.00 -> retailAbove!
    // Check rounding +5% on another grade/test; here verify:
    // cropActive GRADE_1: ceiling 110.00 yesterday, retail 108.00, 1 ACCEPTED listing at 105.00
    // cropActive GRADE_2: no ceiling -> NO_BASIS, customerPriceFollows true
    // cropSameDay GRADE_1: ceiling starting TODAY -> SAME_DATE_EXISTS
    // cropScheduled GRADE_1: ceiling starting today + scheduled nextWeek -> SCHEDULED_CONFLICT with scheduledFrom = nextWeek
    const yesterday = addDays(today, -1);
    const fpActiveG1 = newId();
    await pool.query(
      `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, $2, 'GRADE_1', 110.00, $3::date, $4)`,
      [fpActiveG1, cropActive, yesterday, IDS.userSuperAdmin],
    );
    await pool.query(
      `INSERT INTO retail_prices (crop_id, grade, price, fair_price_id, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 108.00, $2, $3::date, $4)`,
      [cropActive, fpActiveG1, yesterday, IDS.userSuperAdmin],
    );
    const farmer = await insertFarmerWithPlot(pool);
    createdFarmerUserIds.push(farmer.userId);
    createdFarmerIds.push(farmer.farmerId);
    const planted = await plantFarmCrop(pool, farmer.farmerId, cropActive, 'GROWING');
    await pool.query(
      `INSERT INTO produce_listings (listing_number, farmer_id, farm_id, farm_crop_id, crop_id, grade, quantity_kg, price_per_kg, fair_price_id, status)
       VALUES ($1, $2, $3, $4, $5, 'GRADE_1', 20, 105.00, $6, 'ACCEPTED')`,
      [`LST-${newId().slice(0, 8)}`, farmer.farmerId, planted.farmId, planted.farmCropId, cropActive, fpActiveG1],
    );

    await pool.query(
      `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 50.00, $2::date, $3)`,
      [cropSameDay, today, IDS.userSuperAdmin],
    );
    const fpSchedToday = newId();
    await pool.query(
      `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, effective_to, set_by)
       VALUES ($1, $2, 'GRADE_1', 60.00, $3::date, $4::date, $5)`,
      [fpSchedToday, cropScheduled, yesterday, addDays(nextWeek, -1), IDS.userSuperAdmin],
    );
    await pool.query(
      `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 70.00, $2::date, $3)`,
      [cropScheduled, nextWeek, IDS.userSuperAdmin],
    );

    // 1) +5% preview on catA: verify 110 + 5% = 116.00 (BR-281c), active only, NO_BASIS on G2, override on G2 -> MANUAL
    const plusRes = await request(app)
      .post('/v1/fair-prices/bulk/preview')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        effectiveFrom: today,
        mode: 'PERCENT',
        percentHundredths: 500,
        filter: { categoryIds: [catA] },
        overrides: [{ cropId: cropActive, grade: 'GRADE_2', ceilingPrice: '75.00' }],
      });
    expect(plusRes.status, JSON.stringify(plusRes.body)).toBe(200);
    const rows = plusRes.body.rows as Array<{
      cropId: string;
      cropName: string;
      grade: string;
      status: string;
      proposedCeiling: string | null;
      source: string | null;
      scheduledFrom: string | null;
      warnings: { retailAbove: unknown[]; listingsAbove: number; customerPriceFollows: boolean };
    }>;

    // Inactive crop and catB crop excluded
    expect(rows.some((r) => r.cropName.includes('Inactive'))).toBe(false);
    expect(rows.some((r) => r.cropName.includes('Other Cat'))).toBe(false);
    // REJECT is never a row
    expect(rows.some((r) => r.grade === 'REJECT')).toBe(false);

    const activeG1 = rows.find((r) => r.cropId === cropActive && r.grade === 'GRADE_1')!;
    expect(activeG1.status).toBe('READY');
    expect(activeG1.proposedCeiling).toBe('116.00');
    expect(activeG1.source).toBe('PERCENT');
    expect(activeG1.warnings.customerPriceFollows).toBe(false);

    const activeG2 = rows.find((r) => r.cropId === cropActive && r.grade === 'GRADE_2')!;
    expect(activeG2.status).toBe('READY');
    expect(activeG2.proposedCeiling).toBe('75.00');
    expect(activeG2.source).toBe('MANUAL');
    expect(activeG2.warnings.customerPriceFollows).toBe(true);

    const sameRow = rows.find((r) => r.cropId === cropSameDay && r.grade === 'GRADE_1')!;
    expect(sameRow.status).toBe('SAME_DATE_EXISTS');

    const schedRow = rows.find((r) => r.cropId === cropScheduled && r.grade === 'GRADE_1')!;
    expect(schedRow.status).toBe('SCHEDULED_CONFLICT');
    expect(schedRow.scheduledFrom).toBe(nextWeek);

    // 2) -10% preview on cropActive G1 -> 110 * 0.9 = 99.00 -> below retail 108.00 and listing 105.00!
    const minusRes = await request(app)
      .post('/v1/fair-prices/bulk/preview')
      .set('Authorization', `Bearer ${superToken}`)
      .send({
        effectiveFrom: today,
        mode: 'PERCENT',
        percentHundredths: -1000,
        filter: { categoryIds: [catA], cropIds: [cropActive] },
      });
    expect(minusRes.status).toBe(200);
    const minusG1 = (minusRes.body.rows as typeof rows).find((r) => r.grade === 'GRADE_1')!;
    expect(minusG1.proposedCeiling).toBe('99.00');
    expect(minusG1.warnings.retailAbove).toHaveLength(1);
    expect(minusG1.warnings.listingsAbove).toBe(1);
    const minusG2 = (minusRes.body.rows as typeof rows).find((r) => r.grade === 'GRADE_2')!;
    expect(minusG2.status).toBe('NO_BASIS');
  });

  it('BR-281e / BR-281f / BR-281g / BR-09b: bulk apply is atomic, returns 409 on same-day / stale basis, 422 on PERCENT mismatch, writes before/after + batch audit, returns affectedRetailPrices, replays idempotently', async () => {
    const cat = await makeCategory('apply-cat', 'Apply Cat', 30);
    const crop = await makeCrop(cat, 'Apply Crop', { supportedGrades: ['GRADE_1', 'GRADE_2'] });
    const twoDaysAgo = addDays(today, -2);

    const fpOldId = newId();
    await pool.query(
      `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, $2, 'GRADE_1', 100.00, $3::date, $4)`,
      [fpOldId, crop, twoDaysAgo, IDS.userSuperAdmin],
    );
    await pool.query(
      `INSERT INTO retail_prices (crop_id, grade, price, fair_price_id, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 98.00, $2, $3::date, $4)`,
      [crop, fpOldId, twoDaysAgo, IDS.userSuperAdmin],
    );

    // 1) PERCENT mismatch -> 422
    const mismatchRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        mode: 'PERCENT',
        percentHundredths: -1000,
        items: [
          {
            cropId: crop,
            grade: 'GRADE_1',
            ceilingPrice: '85.00', // server -10% of 100 is 90.00, not 85.00!
            effectiveFrom: today,
            basisFairPriceId: fpOldId,
            source: 'PERCENT',
          },
        ],
      });
    expect(mismatchRes.status).toBe(422);

    // 2) Stale basis -> 409
    const staleRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        mode: 'MANUAL',
        items: [
          {
            cropId: crop,
            grade: 'GRADE_1',
            ceilingPrice: '90.00',
            effectiveFrom: today,
            basisFairPriceId: newId(),
            source: 'MANUAL',
          },
        ],
      });
    expect(staleRes.status).toBe(409);

    // 3) Valid apply (-10% = 90.00, below retail 98.00) with note & Idempotency-Key -> 200
    const idemKey = crypto.randomUUID();
    const okBody = {
      mode: 'PERCENT',
      percentHundredths: -1000,
      note: 'Weekly festive market cut',
      items: [
        {
          cropId: crop,
          grade: 'GRADE_1',
          ceilingPrice: '90.00',
          effectiveFrom: today,
          basisFairPriceId: fpOldId,
          source: 'PERCENT',
        },
        {
          cropId: crop,
          grade: 'GRADE_2',
          ceilingPrice: '60.00',
          effectiveFrom: today,
          basisFairPriceId: null,
          source: 'MANUAL',
        },
      ],
    };

    const okRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', idemKey)
      .send(okBody);
    expect(okRes.status, JSON.stringify(okRes.body)).toBe(200);
    expect(okRes.body.applied).toBe(2);
    expect(okRes.body.batchId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(okRes.body.affectedRetailPrices).toHaveLength(1);
    expect(okRes.body.items[0].notes).toBe('Weekly festive market cut');

    // Replay returns identical batchId and writes once
    const replayRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', idemKey)
      .send(okBody);
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.batchId).toBe(okRes.body.batchId);

    // Audit rows: 2 item rows (with before + after + batchId) + 1 fair_price_batch summary row
    const audits = await pool.query<{
      entity_type: string;
      entity_id: string;
      before: Record<string, unknown> | null;
      after: Record<string, unknown> | null;
    }>(
      `SELECT entity_type, entity_id, before, after
         FROM audit_log
        WHERE action_code = 'pricing.fair_price.bulk_update'
          AND (entity_id = $1::uuid OR after->>'batchId' = $1::text)
        ORDER BY created_at ASC`,
      [okRes.body.batchId],
    );
    const batchRow = audits.rows.find((r) => r.entity_type === 'fair_price_batch');
    const itemRows = audits.rows.filter((r) => r.entity_type === 'fair_price');
    expect(batchRow).toBeDefined();
    expect(batchRow!.after).toMatchObject({ count: 2, effectiveFrom: today, note: 'Weekly festive market cut' });
    expect(itemRows).toHaveLength(2);
    const g1Audit = itemRows.find((r) => r.after?.grade === 'GRADE_1')!;
    expect(g1Audit.before).toMatchObject({ fairPriceId: fpOldId, ceilingPrice: '100.00' });
    expect(g1Audit.after).toMatchObject({ batchId: okRes.body.batchId, ceilingPrice: '90.00', source: 'PERCENT' });

    // 4) Second apply on SAME date -> 409 SAME_DATE_EXISTS (NOT 500!)
    const dupRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({
        mode: 'MANUAL',
        items: [
          {
            cropId: crop,
            grade: 'GRADE_1',
            ceilingPrice: '92.00',
            effectiveFrom: today,
            source: 'MANUAL',
          },
        ],
      });
    expect(dupRes.status).toBe(409);
  });

  it('BR-281h: system_config overrides (rounding=1, max_increase=20) are honoured & D19 editable validation enforced', async () => {
    // Reject bad rounding value (25) and bad _pct (101)
    const badRound = await request(app)
      .patch('/v1/admin/system-config/pricing.bulk_rounding_paise')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ value: 25 });
    expect(badRound.status).toBe(422);

    const badPct = await request(app)
      .patch('/v1/admin/system-config/pricing.bulk_max_increase_pct')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ value: 101 });
    expect(badPct.status).toBe(422);

    try {
      const okRound = await request(app)
        .patch('/v1/admin/system-config/pricing.bulk_rounding_paise')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ value: 1 });
      expect(okRound.status).toBe(200);

      const okMax = await request(app)
        .patch('/v1/admin/system-config/pricing.bulk_max_increase_pct')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ value: 20 });
      expect(okMax.status).toBe(200);

      const cat = await makeCategory('cfg-cat', 'Cfg Cat', 40);
      const crop = await makeCrop(cat, 'Cfg Crop', { supportedGrades: ['GRADE_1'] });
      await pool.query(
        `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
         VALUES ($1, 'GRADE_1', 110.00, $2::date, $3)`,
        [crop, addDays(today, -1), IDS.userSuperAdmin],
      );

      // +25% now refused (max=20)
      const overRes = await request(app)
        .post('/v1/fair-prices/bulk/preview')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ effectiveFrom: today, mode: 'PERCENT', percentHundredths: 2500, filter: { categoryIds: [cat] } });
      expect(overRes.status).toBe(422);

      // +5% now uses rounding=1 -> 115.50
      const okPreview = await request(app)
        .post('/v1/fair-prices/bulk/preview')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ effectiveFrom: today, mode: 'PERCENT', percentHundredths: 500, filter: { categoryIds: [cat] } });
      expect(okPreview.status).toBe(200);
      expect(okPreview.body.rows[0].proposedCeiling).toBe('115.50');

      // Active crop with empty supported_grades = {} falls back to all 3 sellable grades
      const emptyGradesCrop = await makeCrop(cat, 'Empty Grades Veg', { supportedGrades: [] });
      const fallbackRes = await request(app)
        .post('/v1/fair-prices/bulk/preview')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ effectiveFrom: today, mode: 'MANUAL', filter: { cropIds: [emptyGradesCrop] } });
      expect(fallbackRes.status).toBe(200);
      expect(fallbackRes.body.rows.map((r: { grade: string }) => r.grade)).toEqual(['GRADE_1', 'GRADE_2', 'GRADE_3']);
    } finally {
      await request(app)
        .patch('/v1/admin/system-config/pricing.bulk_rounding_paise')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ value: 100 });
      await request(app)
        .patch('/v1/admin/system-config/pricing.bulk_max_increase_pct')
        .set('Authorization', `Bearer ${superToken}`)
        .send({ value: 100 });
    }
  });

  it('BR-281d (F5.1): soft-deleted PENDING_APPROVAL listing above new ceiling is NOT counted in listingsAbove', async () => {
    const cat = await makeCategory('softdel-cat', 'SoftDel Cat', 50);
    const crop = await makeCrop(cat, 'SoftDel Crop', { supportedGrades: ['GRADE_1'] });
    const fpId = newId();
    await pool.query(
      `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, $2, 'GRADE_1', 120.00, $3::date, $4)`,
      [fpId, crop, addDays(today, -1), IDS.userSuperAdmin],
    );
    const farmer = await insertFarmerWithPlot(pool);
    createdFarmerUserIds.push(farmer.userId);
    createdFarmerIds.push(farmer.farmerId);
    const planted = await plantFarmCrop(pool, farmer.farmerId, crop, 'GROWING');
    await pool.query(
      `INSERT INTO produce_listings (listing_number, farmer_id, farm_id, farm_crop_id, crop_id, grade, quantity_kg, price_per_kg, fair_price_id, status)
       VALUES ($1, $2, $3, $4, $5, 'GRADE_1', 10, 115.00, $6, 'PENDING_APPROVAL')`,
      [`LST-LIVE-${newId().slice(0, 8)}`, farmer.farmerId, planted.farmId, planted.farmCropId, crop, fpId],
    );
    await pool.query(
      `INSERT INTO produce_listings (listing_number, farmer_id, farm_id, farm_crop_id, crop_id, grade, quantity_kg, price_per_kg, fair_price_id, status, deleted_at)
       VALUES ($1, $2, $3, $4, $5, 'GRADE_1', 10, 115.00, $6, 'PENDING_APPROVAL', now())`,
      [`LST-DEL-${newId().slice(0, 8)}`, farmer.farmerId, planted.farmId, planted.farmCropId, crop, fpId],
    );

    const preview = await request(app)
      .post('/v1/fair-prices/bulk/preview')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ effectiveFrom: today, mode: 'PERCENT', percentHundredths: -1000, filter: { categoryIds: [cat] } });
    expect(preview.status).toBe(200);
    expect(preview.body.rows[0].warnings.listingsAbove).toBe(1);
  });

  it('BR-281b (F6.2): preview rows are ordered by category sort_order ASC, crop name ASC, grade ASC', async () => {
    const catLate = await makeCategory('sort-late', 'Sort Late', 200);
    const catEarly = await makeCategory('sort-early', 'Sort Early', 10);
    await makeCrop(catLate, 'Apple', { supportedGrades: ['GRADE_1'] });
    await makeCrop(catEarly, 'Zucchini', { supportedGrades: ['GRADE_2', 'GRADE_1'] });
    await makeCrop(catEarly, 'Beet', { supportedGrades: ['GRADE_1'] });

    const res = await request(app)
      .post('/v1/fair-prices/bulk/preview')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ effectiveFrom: today, mode: 'MANUAL', filter: { categoryIds: [catLate, catEarly] } });
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r: { cropName: string; grade: string }) => `${r.cropName}:${r.grade}`)).toEqual([
      'Beet:GRADE_1',
      'Zucchini:GRADE_1',
      'Zucchini:GRADE_2',
      'Apple:GRADE_1',
    ]);
  });

  it('BR-281e / BR-281g (F6.2): SCHEDULED_CONFLICT 409, unknown/inactive crop 422, nothing written on any failure, and key replay writes once', async () => {
    const cat = await makeCategory('atomic-cat', 'Atomic Cat', 60);
    const activeCrop = await makeCrop(cat, 'Atomic Active', { supportedGrades: ['GRADE_1'] });
    const inactiveCrop = await makeCrop(cat, 'Atomic Inactive', { supportedGrades: ['GRADE_1'], isActive: false });
    await pool.query(
      `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, 'GRADE_1', 100.00, $2::date, $3)`,
      [activeCrop, nextWeek, IDS.userSuperAdmin],
    );

    const countRows = async () => {
      const fp = await pool.query<{ c: string }>('SELECT count(*)::text AS c FROM fair_prices WHERE crop_id = ANY($1::uuid[])', [
        [activeCrop, inactiveCrop],
      ]);
      const al = await pool.query<{ c: string }>(
        `SELECT count(*)::text AS c FROM audit_log WHERE action_code = 'pricing.fair_price.bulk_update'`,
      );
      return { fp: Number(fp.rows[0]!.c), audit: Number(al.rows[0]!.c) };
    };

    const beforeFail = await countRows();

    const schedRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ mode: 'MANUAL', items: [{ cropId: activeCrop, grade: 'GRADE_1', ceilingPrice: '90.00', effectiveFrom: today }] });
    expect(schedRes.status).toBe(409);
    expect(schedRes.body.meta?.reason).toBe('SCHEDULED_CONFLICT');

    const inactiveRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ mode: 'MANUAL', items: [{ cropId: inactiveCrop, grade: 'GRADE_1', ceilingPrice: '90.00', effectiveFrom: today }] });
    expect(inactiveRes.status).toBe(422);

    const unknownRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ mode: 'MANUAL', items: [{ cropId: newId(), grade: 'GRADE_1', ceilingPrice: '90.00', effectiveFrom: today }] });
    expect(unknownRes.status).toBe(422);

    const rejectRes = await request(app)
      .post('/v1/fair-prices/bulk')
      .set('Authorization', `Bearer ${superToken}`)
      .set('Idempotency-Key', crypto.randomUUID())
      .send({ mode: 'MANUAL', items: [{ cropId: activeCrop, grade: 'REJECT', ceilingPrice: '90.00', effectiveFrom: today }] });
    expect(rejectRes.status).toBe(422);

    expect(await countRows()).toEqual(beforeFail);

    // Replay writes once (both fair_prices and audit_log)
    const cleanCrop = await makeCrop(cat, 'Replay Crop', { supportedGrades: ['GRADE_1'] });
    const replayKey = crypto.randomUUID();
    const beforeReplay = await pool.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM audit_log WHERE action_code = 'pricing.fair_price.bulk_update'`,
    );
    const body = { mode: 'MANUAL', items: [{ cropId: cleanCrop, grade: 'GRADE_1', ceilingPrice: '80.00', effectiveFrom: today }] };
    const r1 = await request(app).post('/v1/fair-prices/bulk').set('Authorization', `Bearer ${superToken}`).set('Idempotency-Key', replayKey).send(body);
    const r2 = await request(app).post('/v1/fair-prices/bulk').set('Authorization', `Bearer ${superToken}`).set('Idempotency-Key', replayKey).send(body);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r2.body.batchId).toBe(r1.body.batchId);
    const fpAfter = await pool.query<{ c: string }>('SELECT count(*)::text AS c FROM fair_prices WHERE crop_id = $1', [cleanCrop]);
    const auditAfter = await pool.query<{ c: string }>(
      `SELECT count(*)::text AS c FROM audit_log WHERE action_code = 'pricing.fair_price.bulk_update'`,
    );
    expect(Number(fpAfter.rows[0]!.c)).toBe(1);
    expect(Number(auditAfter.rows[0]!.c) - Number(beforeReplay.rows[0]!.c)).toBe(2); // 1 item + 1 batch
  });

  it('BR-281e (F6.2): nothing written after a failed apply (past date, same date, stale basis, PERCENT mismatch): fair_prices and audit_log counts unchanged', async () => {
    const cat = await makeCategory('nowrite-cat', 'NoWrite Cat', 70);
    const crop = await makeCrop(cat, 'NoWrite Crop', { supportedGrades: ['GRADE_1', 'GRADE_2'] });
    const fpBasis = newId();
    await pool.query(
      `INSERT INTO fair_prices (id, crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, $2, 'GRADE_1', 100.00, $3::date, $4)`,
      [fpBasis, crop, addDays(today, -2), IDS.userSuperAdmin],
    );
    // GRADE_2 already has a ceiling starting today: a second one for today is SAME_DATE_EXISTS.
    await pool.query(
      `INSERT INTO fair_prices (crop_id, grade, ceiling_price, effective_from, set_by)
       VALUES ($1, 'GRADE_2', 70.00, $2::date, $3)`,
      [crop, today, IDS.userSuperAdmin],
    );

    const countRows = async () => {
      const fp = await pool.query<{ c: string }>('SELECT count(*)::text AS c FROM fair_prices WHERE crop_id = $1', [crop]);
      const al = await pool.query<{ c: string }>(
        `SELECT count(*)::text AS c FROM audit_log WHERE action_code = 'pricing.fair_price.bulk_update'`,
      );
      return { fp: Number(fp.rows[0]!.c), audit: Number(al.rows[0]!.c) };
    };
    const apply = (body: Record<string, unknown>) =>
      request(app)
        .post('/v1/fair-prices/bulk')
        .set('Authorization', `Bearer ${superToken}`)
        .set('Idempotency-Key', crypto.randomUUID())
        .send(body);

    const before = await countRows();
    expect(before.fp).toBe(2);

    const cases: Array<{ name: string; body: Record<string, unknown>; status: number; reason?: string }> = [
      {
        name: 'past date',
        body: { mode: 'MANUAL', items: [{ cropId: crop, grade: 'GRADE_1', ceilingPrice: '90.00', effectiveFrom: addDays(today, -1), basisFairPriceId: fpBasis }] },
        status: 422,
      },
      {
        name: 'same date',
        body: { mode: 'MANUAL', items: [{ cropId: crop, grade: 'GRADE_2', ceilingPrice: '75.00', effectiveFrom: today }] },
        status: 409,
        reason: 'SAME_DATE_EXISTS',
      },
      {
        name: 'stale basis',
        body: { mode: 'MANUAL', items: [{ cropId: crop, grade: 'GRADE_1', ceilingPrice: '90.00', effectiveFrom: today, basisFairPriceId: newId() }] },
        status: 409,
        reason: 'STALE_BASIS',
      },
      {
        name: 'PERCENT mismatch',
        body: {
          mode: 'PERCENT',
          percentHundredths: -1000,
          items: [{ cropId: crop, grade: 'GRADE_1', ceilingPrice: '85.00', effectiveFrom: today, basisFairPriceId: fpBasis, source: 'PERCENT' }],
        },
        status: 422,
      },
    ];

    for (const c of cases) {
      const res = await apply(c.body);
      expect(res.status, `${c.name}: ${JSON.stringify(res.body)}`).toBe(c.status);
      if (c.reason) expect(res.body.meta?.reason, c.name).toBe(c.reason);
      expect(await countRows(), `${c.name}: nothing written`).toEqual(before);
    }
  });

  it('BR-281h (F6.2): default fallback bounds apply when system_config pricing.bulk_* rows are missing', async () => {
    await withRollback(async (tx) => {
      await tx.query(`DELETE FROM system_config WHERE key LIKE 'pricing.bulk_%'`);
      const { pricingRepo } = await import('./pricing.repo.js');
      const cfg = await pricingRepo.getBulkConfig(tx);
      expect(cfg).toEqual({ roundingPaise: 100, maxIncreasePct: 100, maxDecreasePct: 50 });
    });
  });
});
