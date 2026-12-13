/**
 * BR-263 item 10 against PostgreSQL + the real HTTP app: the farmer's three crop lists (the
 * crop-master picker, the planted crops of a plot, and the Create Listing growable crops) carry the
 * crop TYPE's category slug and name, read with a join in the SAME query as the crops.
 *
 * The HTTP request cannot share a rolled-back transaction (the app uses the pool), so a small
 * fixture (a farmer, a plot, two crop types in two categories, two plantings) is committed in
 * beforeAll and deleted in afterAll; requireTestDatabaseName refuses to do that in a database whose
 * name does not contain "test". No file is stored: the image key is only signed, never read.
 */
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { insertCrop, insertFarmerWithPlot, requireDatabaseTables, requireTestDatabaseName, type FarmerFixture } from '../../test/dbFixtures.js';
import { describeIfDatabase, newId } from '../../test/factories.js';
import { listGrowableCropsResponse } from '../listings/listings.schema.js';
import { listFarmCropsResponse, listFarmerCropMasterResponse } from './crops.schema.js';

const app = createApp();

let ready = false;
let fx: FarmerFixture | null = null;
const cropIds: string[] = [];
let imagedCropId = ''; // an imaged crop type in one category
let otherCropId = ''; // a crop type in another category, no image
let imagedFarmCropId = '';
let otherFarmCropId = '';
const categories: { a: { slug: string; name: string }; b: { slug: string; name: string } } = {
  a: { slug: '', name: '' },
  b: { slug: '', name: '' },
};
const imageKey = `crop_image/br263r-crop-category-${newId()}.png`;

beforeAll(async () => {
  ready = await requireDatabaseTables('crop_master', 'categories', 'farm_crops', 'plots', 'farms', 'farmers', 'users');
  if (!ready) return;
  await requireTestDatabaseName(pool);
  const col = await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'crop_master' AND column_name = 'image_key'`);
  const cats = await pool.query<{ id: string; slug: string; name: string }>('SELECT id, slug, name FROM categories ORDER BY sort_order, slug LIMIT 2');
  ready = col.rowCount === 1 && cats.rows.length === 2; // migration 0227 applied, two categories seeded
  if (!ready) return;
  const [catA, catB] = cats.rows as [{ id: string; slug: string; name: string }, { id: string; slug: string; name: string }];
  categories.a = { slug: catA.slug, name: catA.name };
  categories.b = { slug: catB.slug, name: catB.name };

  fx = await insertFarmerWithPlot(pool);
  imagedCropId = await insertCrop(pool);
  otherCropId = await insertCrop(pool);
  cropIds.push(imagedCropId, otherCropId);
  await pool.query('UPDATE crop_master SET image_key = $2, category_id = $3 WHERE id = $1', [imagedCropId, imageKey, catA.id]);
  await pool.query('UPDATE crop_master SET category_id = $2 WHERE id = $1', [otherCropId, catB.id]);

  imagedFarmCropId = newId();
  otherFarmCropId = newId();
  // GROWING and HARVESTED (one GROWING per plot), so both are also growable (Create Listing, BR-253).
  await pool.query(
    `INSERT INTO farm_crops (id, plot_id, crop_id, status) VALUES ($1, $3, $4, 'GROWING'), ($2, $3, $5, 'HARVESTED')`,
    [imagedFarmCropId, otherFarmCropId, fx.plotId, imagedCropId, otherCropId],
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

function farmerAuth(): Record<string, string> {
  return {
    Authorization: `Bearer ${signAccessToken({ sub: fx!.userId, roles: [{ code: RoleCode.FARMER }], farmerId: fx!.farmerId, customerId: null })}`,
  };
}

describeIfDatabase('BR-263r farmer crop lists carry the crop category (PostgreSQL + HTTP)', () => {
  it('BR-263r: GET /farmers/me/crop-master answers each crop type with its category slug and name', async (ctx) => {
    if (!ready || fx === null) ctx.skip();

    const res = await request(app).get('/v1/farmers/me/crop-master').set(farmerAuth());

    expect(res.status).toBe(200);
    expect(listFarmerCropMasterResponse.safeParse(res.body).success).toBe(true);
    const items = res.body.items as Array<Record<string, unknown>>;
    expect(items.find((c) => c['id'] === imagedCropId)).toMatchObject({ categorySlug: categories.a.slug, categoryName: categories.a.name });
    expect(items.find((c) => c['id'] === otherCropId)).toMatchObject({ categorySlug: categories.b.slug, categoryName: categories.b.name });
    // Every seeded crop has a category, so nothing on the picker is left uncategorised.
    for (const crop of items) expect(typeof crop['categorySlug']).toBe('string');
  });

  it('BR-263r: GET /farmers/me/plots/{plotId}/crops answers each planting with its crop type category', async (ctx) => {
    if (!ready || fx === null) ctx.skip();

    const res = await request(app).get(`/v1/farmers/me/plots/${fx!.plotId}/crops`).set(farmerAuth());

    expect(res.status).toBe(200);
    expect(listFarmCropsResponse.safeParse(res.body).success).toBe(true);
    const items = res.body.items as Array<Record<string, unknown>>;
    const imaged = items.find((c) => c['id'] === imagedFarmCropId);
    expect(imaged).toMatchObject({ categorySlug: categories.a.slug, categoryName: categories.a.name });
    expect(typeof imaged!['cropImageUrl']).toBe('string'); // BR-263p unchanged by the join
    expect(items.find((c) => c['id'] === otherFarmCropId)).toMatchObject({ categorySlug: categories.b.slug, categoryName: categories.b.name });

    const detail = await request(app).get(`/v1/farmers/me/crops/${otherFarmCropId}`).set(farmerAuth());
    expect(detail.status).toBe(200);
    expect(detail.body).toMatchObject({ categorySlug: categories.b.slug, categoryName: categories.b.name });
  });

  it('BR-263r: GET /listings/growable-crops answers each grown crop with its category and nothing else new', async (ctx) => {
    if (!ready || fx === null) ctx.skip();

    const res = await request(app).get('/v1/listings/growable-crops').set(farmerAuth());

    expect(res.status).toBe(200);
    expect(listGrowableCropsResponse.safeParse(res.body).success).toBe(true);
    const items = res.body.items as Array<Record<string, unknown>>;
    expect(items.map((c) => c['id']).sort()).toEqual([imagedCropId, otherCropId].sort());
    const imaged = items.find((c) => c['id'] === imagedCropId)!;
    expect(Object.keys(imaged).sort()).toEqual(['categoryName', 'categorySlug', 'id', 'imageUrl', 'name', 'nameTa', 'slug']);
    expect(imaged).toMatchObject({ categorySlug: categories.a.slug, categoryName: categories.a.name });
    expect(items.find((c) => c['id'] === otherCropId)).toMatchObject({ categorySlug: categories.b.slug, categoryName: categories.b.name });
  });
});
