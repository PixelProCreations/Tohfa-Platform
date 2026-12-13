/**
 * Farm Diary activityFields + date/time validation against PostgreSQL — BR-267f, BR-268a..c.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { REPO_ROOT } from '../../paths.js';
import { ensureStandardUsers, requireDatabaseTables } from '../../test/dbFixtures.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';

const TABLES = [
  'zones',
  'users',
  'farmers',
  'farms',
  'plots',
  'crop_master',
  'farm_crops',
  'diary_activity_categories',
  'diary_sub_activities',
  'diary_entries',
];

function addDaysIst(days: number): string {
  const ist = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const d = new Date(`${ist}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describeIfDatabase('BR-267f & BR-268a..c: Farm Diary details and time (PostgreSQL)', () => {
  const app = createApp();
  let ready = false;
  let zoneId = '';
  let farmerId = '';
  let farmerUserId = '';
  let farmerToken = '';
  let adminToken = '';
  let plotId = '';
  let farmCropId = '';
  let legacyEntryId = '';
  const createdIds = {
    entryIds: [] as string[],
    farmCropIds: [] as string[],
    plotIds: [] as string[],
    farmIds: [] as string[],
    farmerIds: [] as string[],
    userIds: [] as string[],
    zoneIds: [] as string[],
  };

  beforeAll(async () => {
    ready = await requireDatabaseTables(...TABLES);
    if (!ready) return;
    await ensureStandardUsers(pool);

    const tag = newId().slice(0, 8);
    zoneId = newId();
    farmerUserId = newId();
    farmerId = newId();
    const farmId = newId();
    plotId = newId();
    farmCropId = newId();
    createdIds.zoneIds.push(zoneId);
    createdIds.userIds.push(farmerUserId);
    createdIds.farmerIds.push(farmerId);
    createdIds.farmIds.push(farmId);
    createdIds.plotIds.push(plotId);
    createdIds.farmCropIds.push(farmCropId);

    await pool.query(
      `INSERT INTO zones (id, code, name, is_active) VALUES ($1, $2, $3, true)`,
      [zoneId, `Z_${tag}`, `Zone ${tag}`],
    );
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, $3, 'FARMER', 'ACTIVE')`,
      [farmerUserId, `+9198${String(Math.floor(10000000 + Math.random() * 89999999))}`, `Farmer ${tag}`],
    );
    await pool.query(
      `INSERT INTO farmers (id, user_id, tohfa_farmer_id, district, kyc_status, application_status, zone_id) VALUES ($1, $2, $3, 'The Nilgiris', 'VERIFIED', 'APPROVED', $4)`,
      [farmerId, farmerUserId, `TF-${tag}`, zoneId],
    );
    await pool.query(
      `INSERT INTO farms (id, farmer_id, name, district, is_primary) VALUES ($1, $2, $3, 'The Nilgiris', true)`,
      [farmId, farmerId, `Farm ${tag}`],
    );
    await pool.query(
      `INSERT INTO plots (id, farm_id, name, area_acres) VALUES ($1, $2, $3, 1.5)`,
      [plotId, farmId, `Plot ${tag}`],
    );
    const cropRes = await pool.query<{ id: string }>(`SELECT id FROM crop_master WHERE deleted_at IS NULL LIMIT 1`);
    const cropMasterId = cropRes.rows[0]!.id;
    await pool.query(
      `INSERT INTO farm_crops (id, plot_id, crop_id, status, planted_on) VALUES ($1, $2, $3, 'GROWING', '2026-08-01')`,
      [farmCropId, plotId, cropMasterId],
    );

    // Pre-existing row with no activity_time column value (BR-268c)
    legacyEntryId = newId();
    createdIds.entryIds.push(legacyEntryId);
    await pool.query(
      `INSERT INTO diary_entries (id, farmer_id, plot_id, farm_crop_id, category_key, sub_activity_key, activity_fields, minutes, notes, activity_on)
       VALUES ($1, $2, $3, $4, 'water_mgmt', 'water_mgmt.irrigation', '{"irrigationMethod":"Drip"}'::jsonb, 40, 'legacy', '2026-09-01')`,
      [legacyEntryId, farmerId, plotId, farmCropId],
    );

    farmerToken = signAccessToken({
      sub: farmerUserId,
      roles: [{ code: RoleCode.FARMER }],
      farmerId,
      customerId: null,
    });
    adminToken = signAccessToken({
      sub: IDS.userSuperAdmin,
      roles: [{ code: RoleCode.SUPER_ADMIN }],
      farmerId: null,
      customerId: null,
    });
  });

  afterAll(async () => {
    if (!ready) return;
    if (createdIds.entryIds.length > 0) {
      await pool.query(`DELETE FROM diary_entries WHERE id = ANY($1::uuid[]) OR farmer_id = $2`, [createdIds.entryIds, farmerId]).catch(() => undefined);
    } else if (farmerId) {
      await pool.query(`DELETE FROM diary_entries WHERE farmer_id = $1`, [farmerId]).catch(() => undefined);
    }
    if (createdIds.farmCropIds.length > 0) await pool.query(`DELETE FROM farm_crops WHERE id = ANY($1::uuid[])`, [createdIds.farmCropIds]).catch(() => undefined);
    if (createdIds.plotIds.length > 0) await pool.query(`DELETE FROM plots WHERE id = ANY($1::uuid[])`, [createdIds.plotIds]).catch(() => undefined);
    if (createdIds.farmIds.length > 0) await pool.query(`DELETE FROM farms WHERE id = ANY($1::uuid[])`, [createdIds.farmIds]).catch(() => undefined);
    if (createdIds.farmerIds.length > 0) await pool.query(`DELETE FROM farmers WHERE id = ANY($1::uuid[])`, [createdIds.farmerIds]).catch(() => undefined);
    if (createdIds.userIds.length > 0) await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [createdIds.userIds]).catch(() => undefined);
    if (createdIds.zoneIds.length > 0) await pool.query(`DELETE FROM zones WHERE id = ANY($1::uuid[])`, [createdIds.zoneIds]).catch(() => undefined);
  });

  it('BR-267f: HTTP farmer create/edit & admin on-behalf enforce activityFields shape and persist to Postgres', async (ctx) => {
    if (!ready) ctx.skip();

    // Valid farmer create with harvesting qty
    const ok = await request(app)
      .post('/v1/farmers/me/diary/entries')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        plotId,
        farmCropId,
        categoryKey: 'harvesting',
        subActivityKey: 'harvesting.harvesting',
        minutes: 60,
        activityFields: { quantityHarvested: { value: 18.5, unit: 'KG' }, labourCount: 3 },
      });
    expect(ok.status).toBe(201);
    expect(ok.body.activityFields).toEqual({ quantityHarvested: { value: 18.5, unit: 'KG' }, labourCount: 3 });

    // Invalid farmer create -> 422 naming body.activityFields.*
    const bad = await request(app)
      .post('/v1/farmers/me/diary/entries')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        plotId,
        farmCropId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 30,
        activityFields: { irrigationMethod: 'Drip' },
      });
    expect(bad.status).toBe(422);
    expect(bad.body.code).toBe('VALIDATION_FAILED');
    expect(bad.body.errors).toHaveProperty('body.activityFields.irrigationMethod');

    // Admin on-behalf create with invalid details -> 422; with {} -> 201
    const adminBad = await request(app)
      .post(`/v1/admin/farmers/${farmerId}/diary/entries`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        plotId,
        farmCropId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 30,
        activityFields: { bogusKey: 1 },
      });
    expect(adminBad.status).toBe(422);
    expect(adminBad.body.errors).toHaveProperty('body.activityFields.bogusKey');

    const adminEmptyOk = await request(app)
      .post(`/v1/admin/farmers/${farmerId}/diary/entries`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        plotId,
        farmCropId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 30,
        activityFields: {},
      });
    expect(adminEmptyOk.status).toBe(201);
    expect(adminEmptyOk.body.activityFields).toEqual({});
  });

  it('BR-268a/b (HTTP/DB): rejects future date, stores HH:MM activityTime, rejects invalid formats', async (ctx) => {
    if (!ready) ctx.skip();

    const futureDate = addDaysIst(1);
    const futureRes = await request(app)
      .post('/v1/farmers/me/diary/entries')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        plotId,
        farmCropId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 30,
        activityOn: futureDate,
        activityFields: { irrigationMethod: 'DRIP' },
      });
    expect(futureRes.status).toBe(422);
    expect(futureRes.body.errors).toHaveProperty('body.activityOn');

    const badTime = await request(app)
      .post('/v1/farmers/me/diary/entries')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        plotId,
        farmCropId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 30,
        activityTime: '25:00',
        activityFields: { irrigationMethod: 'DRIP' },
      });
    expect(badTime.status).toBe(422);

    const today = addDaysIst(0);
    const created = await request(app)
      .post('/v1/farmers/me/diary/entries')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({
        plotId,
        farmCropId,
        categoryKey: 'water_mgmt',
        subActivityKey: 'water_mgmt.irrigation',
        minutes: 30,
        activityOn: today,
        activityTime: '09:15',
        activityFields: { irrigationMethod: 'DRIP' },
      });
    expect(created.status).toBe(201);
    expect(created.body.activityTime).toBe('09:15');

    const fetched = await request(app)
      .get(`/v1/farmers/me/diary/entries/${created.body.id}`)
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(fetched.status).toBe(200);
    expect(fetched.body.activityTime).toBe('09:15');
  });

  it('BR-268c (DB): migration 0231 adds nullable activity_time time with no default/UPDATE/DELETE and existing rows read null', async (ctx) => {
    if (!ready) ctx.skip();

    const sql = readFileSync(join(REPO_ROOT, 'db/migrations/0231_diary_entry_activity_time.sql'), 'utf8');
    const upStart = sql.indexOf('-- +migrate Up');
    const downStart = sql.indexOf('-- +migrate Down');
    expect(upStart).toBeGreaterThanOrEqual(0);
    expect(downStart).toBeGreaterThan(upStart);
    const upSection = sql.slice(upStart, downStart);
    expect(upSection).toMatch(/ADD\s+COLUMN\s+activity_time\s+time\b/i);
    expect(upSection).toMatch(/COMMENT\s+ON\s+COLUMN\s+diary_entries\.activity_time/i);
    const upWithoutStrings = upSection.replace(/'(?:''|[^'])*'/g, "''");
    expect(upWithoutStrings).not.toMatch(/\bDEFAULT\b/i);
    expect(upWithoutStrings).not.toMatch(/\bNOT\s+NULL\b/i);
    expect(upWithoutStrings).not.toMatch(/\bUPDATE\b/i);
    expect(upWithoutStrings).not.toMatch(/\bDELETE\b/i);

    const col = await pool.query<{ is_nullable: string; column_default: string | null; data_type: string }>(
      `SELECT is_nullable, column_default, data_type
         FROM information_schema.columns
        WHERE table_name = 'diary_entries' AND column_name = 'activity_time'`,
    );
    expect(col.rows).toHaveLength(1);
    expect(col.rows[0]!.is_nullable).toBe('YES');
    expect(col.rows[0]!.column_default).toBeNull();
    expect(col.rows[0]!.data_type).toMatch(/time/i);

    const legacy = await request(app)
      .get(`/v1/farmers/me/diary/entries/${legacyEntryId}`)
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(legacy.status).toBe(200);
    expect(legacy.body.activityTime).toBeNull();
  });
});
