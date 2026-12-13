/**
 * BR-263 against PostgreSQL + the real HTTP app, farm crops: the farmer's planted-crop list joins
 * its crop type's `crop_master.image_key` in the SAME query and answers it as a signed
 * `cropImageUrl`, null for a crop type without an image. The key never reaches the response.
 *
 * The HTTP request cannot share a rolled-back transaction (the app uses the pool), so a small
 * fixture (a farmer, a plot, two crop types, two plantings) is committed in beforeAll and deleted
 * in afterAll; requireTestDatabaseName refuses to do that in a database whose name does not
 * contain "test". No file is stored: the key is only signed, never read.
 */
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { insertCrop, insertFarmerWithPlot, requireDatabaseTables, requireTestDatabaseName, type FarmerFixture } from '../../test/dbFixtures.js';
import { describeIfDatabase, newId } from '../../test/factories.js';
import { listFarmCropsResponse } from './crops.schema.js';

const app = createApp();

let ready = false;
let fx: FarmerFixture | null = null;
const cropIds: string[] = [];
let imagedCropId = '';
let plainCropId = '';
let imagedFarmCropId = '';
let plainFarmCropId = '';
const imageKey = `crop_image/br263-farm-crop-${newId()}.png`;

beforeAll(async () => {
  ready = await requireDatabaseTables('crop_master', 'farm_crops', 'plots', 'farms', 'farmers', 'users');
  if (!ready) return;
  await requireTestDatabaseName(pool);
  const col = await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'crop_master' AND column_name = 'image_key'`);
  ready = col.rowCount === 1; // migration 0227 applied
  if (!ready) return;

  fx = await insertFarmerWithPlot(pool);
  imagedCropId = await insertCrop(pool);
  plainCropId = await insertCrop(pool);
  cropIds.push(imagedCropId, plainCropId);
  await pool.query('UPDATE crop_master SET image_key = $2 WHERE id = $1', [imagedCropId, imageKey]);

  imagedFarmCropId = newId();
  plainFarmCropId = newId();
  await pool.query(
    `INSERT INTO farm_crops (id, plot_id, crop_id, status) VALUES ($1, $3, $4, 'GROWING'), ($2, $3, $5, 'PLANNED')`,
    [imagedFarmCropId, plainFarmCropId, fx.plotId, imagedCropId, plainCropId],
  );
});

afterAll(async () => {
  if (fx !== null) {
    await pool.query('DELETE FROM farm_crops WHERE plot_id = $1', [fx.plotId]).catch(() => undefined);
    await pool.query('DELETE FROM plots WHERE id = $1', [fx.plotId]).catch(() => undefined);
    await pool.query('DELETE FROM farms WHERE id = $1', [fx.farmId]).catch(() => undefined);
    await pool.query('DELETE FROM farmers WHERE id = $1', [fx.farmerId]).catch(() => undefined);
    await pool.query('DELETE FROM users WHERE id = $1', [fx.userId]).catch(() => undefined);
  }
  if (cropIds.length > 0) {
    await pool.query('DELETE FROM crop_milestone_templates WHERE crop_master_id = ANY($1::uuid[])', [cropIds]).catch(() => undefined);
    await pool.query('DELETE FROM crop_master WHERE id = ANY($1::uuid[])', [cropIds]).catch(() => undefined);
  }
});

describeIfDatabase('BR-263 farm crop picture (PostgreSQL + HTTP)', () => {
  it('BR-263p: GET /farmers/me/plots/{plotId}/crops answers cropImageUrl signed for an imaged crop type and null for one without', async (ctx) => {
    if (!ready || fx === null) ctx.skip();
    const auth = {
      Authorization: `Bearer ${signAccessToken({ sub: fx!.userId, roles: [{ code: RoleCode.FARMER }], farmerId: fx!.farmerId, customerId: null })}`,
    };

    const res = await request(app).get(`/v1/farmers/me/plots/${fx!.plotId}/crops`).set(auth);

    expect(res.status).toBe(200);
    expect(listFarmCropsResponse.safeParse(res.body).success).toBe(true);
    const items = res.body.items as Array<Record<string, unknown>>;
    const imaged = items.find((c) => c['id'] === imagedFarmCropId);
    const plain = items.find((c) => c['id'] === plainFarmCropId);
    expect(imaged).toBeDefined();
    expect(plain).toBeDefined();

    const url = new URL(imaged!['cropImageUrl'] as string);
    expect(url.pathname).toBe(`/storage/${imageKey}`);
    expect(url.searchParams.get('sig')).toMatch(/^[0-9a-f]{64}$/);
    expect(Date.parse(url.searchParams.get('expires') ?? '')).toBeGreaterThan(Date.now());
    expect(plain!['cropImageUrl']).toBeNull();

    // The storage key is never a response field (only the signed URL carries it, in its path).
    for (const crop of items) {
      expect(crop).not.toHaveProperty('cropImageKey');
      expect(crop).not.toHaveProperty('imageKey');
      expect(Object.values(crop)).not.toContain(imageKey);
    }
  });
});
