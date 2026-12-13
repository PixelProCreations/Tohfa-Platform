/**
 * BR-263 against PostgreSQL + the real HTTP app: an admin signs a CROP_IMAGE, PUTs the bytes, and
 * sets / replaces / removes the image of a crop type; every role is served a signed URL.
 *
 * These tests go through HTTP, so their writes commit (crop_master rows with a `br263-` slug,
 * their uploads rows and audit rows). The crop rows and the stored files are removed in afterAll;
 * uploads and audit_log rows stay (audit_log is append-only by design). Needs a migrated + seeded
 * `*_test` database with migration 0227.
 */
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { defaultBlobStorage } from '../../storage/blobStorage.js';
import { ensureStandardUsers, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { catalogService } from '../catalog/catalog.service.js';
import { listingsRepo } from '../listings/listings.repo.js';
import { adminCropMasterResponse, listCropMasterResponse } from './crops.schema.js';

const app = createApp();
const bearer = (sub: string, roles: Array<{ code: RoleCode; warehouseId?: string }>, extra: { farmerId?: string; customerId?: string } = {}) => ({
  Authorization: `Bearer ${signAccessToken({ sub, roles, farmerId: extra.farmerId ?? null, customerId: extra.customerId ?? null })}`,
});
const superAdmin = bearer(IDS.userSuperAdmin, [{ code: RoleCode.SUPER_ADMIN }]);
const tohfaAdmin = bearer(IDS.userTohfaAdmin, [{ code: RoleCode.TOHFA_ADMIN }]);
const farmer = bearer(IDS.userFarmer, [{ code: RoleCode.FARMER }], { farmerId: IDS.farmer });

let ready = false;
const createdCropIds: string[] = [];
const storedKeys: string[] = [];

async function jpeg(withExif: boolean): Promise<Buffer> {
  const img = sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 200, g: 90, b: 30 } } });
  return (withExif ? img.withMetadata({ exif: { IFD0: { Make: 'FarmPhone', ImageDescription: 'GPS 11.35, 76.79' } } }) : img).jpeg().toBuffer();
}

/** sign -> (optionally) PUT, as the mobile admin does. Returns the upload id and key. */
async function upload(
  auth: Record<string, string>,
  opts: { purpose?: string; put?: boolean; withExif?: boolean } = {},
): Promise<{ id: string; storageKey: string }> {
  const bytes = await jpeg(opts.withExif ?? false);
  const signed = await request(app)
    .post('/v1/uploads/sign')
    .set(auth)
    .send({ purpose: opts.purpose ?? 'CROP_IMAGE', contentType: 'image/jpeg', sizeBytes: bytes.length, fileName: 'crop.jpg' });
  expect(signed.status).toBe(201);
  storedKeys.push(signed.body.storageKey as string);
  if (opts.put !== false) {
    const put = await request(app).put(`/v1/uploads/mock/${signed.body.storageKey as string}`).set('Content-Type', 'image/jpeg').send(bytes);
    expect(put.status).toBe(201);
  }
  return { id: signed.body.id as string, storageKey: signed.body.storageKey as string };
}

async function categoryId(): Promise<string> {
  return (await pool.query<{ id: string }>('SELECT id FROM categories ORDER BY created_at LIMIT 1')).rows[0]!.id;
}

async function imageKeyOf(cropId: string): Promise<string | null> {
  return (await pool.query<{ image_key: string | null }>('SELECT image_key FROM crop_master WHERE id = $1', [cropId])).rows[0]!.image_key;
}

/** The signed URL must be served by the storage read route: the path + query of the URL. */
function readPath(url: string): string {
  const u = new URL(url);
  return `${u.pathname}${u.search}`;
}

beforeAll(async () => {
  ready = await requireDatabaseTables('crop_master', 'uploads', 'audit_log', 'categories');
  if (!ready) return;
  await requireTestDatabaseName(pool);
  const col = await pool.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'crop_master' AND column_name = 'image_key'`);
  ready = col.rowCount === 1; // migration 0227 applied
  if (ready) await ensureStandardUsers(pool, 'userSuperAdmin', 'userTohfaAdmin');
});

afterAll(async () => {
  if (createdCropIds.length > 0) {
    await pool.query('DELETE FROM crop_milestone_templates WHERE crop_master_id = ANY($1::uuid[])', [createdCropIds]).catch(() => undefined);
    await pool.query('DELETE FROM crop_master WHERE id = ANY($1::uuid[])', [createdCropIds]).catch(() => undefined);
  }
  for (const key of storedKeys) await defaultBlobStorage.delete(key).catch(() => undefined);
});

describeIfDatabase('BR-263 crop type image (PostgreSQL + HTTP)', () => {
  it('BR-263k: sign -> PUT -> create -> replace -> remove, signed URL served to admin and farmer, audited by key', async (ctx) => {
    if (!ready) ctx.skip();
    const first = await upload(superAdmin, { withExif: true });
    expect(first.storageKey).toMatch(/^crop_image\//);

    const slug = `br263-${newId().slice(0, 8)}`;
    const created = await request(app)
      .post('/v1/admin/crop-master')
      .set(superAdmin)
      .send({ slug, name: `BR-263 ${slug}`, categoryId: await categoryId(), imageUploadId: first.id });
    expect(created.status).toBe(201);
    createdCropIds.push(created.body.id as string);
    expect(adminCropMasterResponse.safeParse(created.body).success).toBe(true);
    expect(created.body).not.toHaveProperty('imageKey');
    expect(await imageKeyOf(created.body.id as string)).toBe(first.storageKey);

    // The URL is signed (expires + sig) and actually serves the image, EXIF-free (BR-16).
    const url = created.body.imageUrl as string;
    expect(new URL(url).pathname).toBe(`/storage/${first.storageKey}`);
    expect(new URL(url).searchParams.get('sig')).toMatch(/^[0-9a-f]{64}$/);
    const served = await request(app).get(readPath(url)).buffer(true);
    expect(served.status).toBe(200);
    expect(served.headers['content-type']).toBe('image/jpeg');
    expect(served.headers['cache-control']).toBe('private, no-store');
    expect((await sharp(served.body as Buffer).metadata()).exif).toBeUndefined();
    // The raw key alone (no signature) is not a way in.
    expect((await request(app).get(`/storage/${first.storageKey}`)).status).toBe(404);

    // Audit row: same transaction as the write, carries the key, never the signed URL.
    const audit = await pool.query<{ after: Record<string, unknown> }>(
      `SELECT after FROM audit_log WHERE entity_id = $1 AND action_code = 'crop_taxonomy.crop_master.create'`,
      [created.body.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]!.after['imageKey']).toBe(first.storageKey);
    expect(audit.rows[0]!.after).not.toHaveProperty('imageUrl');

    // The admin list and the farmer picker both carry a signed URL for it.
    const adminList = await request(app).get('/v1/admin/crop-master').set(tohfaAdmin);
    expect(adminList.status).toBe(200);
    expect(new URL(adminList.body.items.find((i: { id: string }) => i.id === created.body.id).imageUrl).pathname).toBe(`/storage/${first.storageKey}`);
    const farmerList = await request(app).get('/v1/farmers/me/crop-master').set(farmer);
    expect(farmerList.status).toBe(200);
    expect(listCropMasterResponse.safeParse(farmerList.body).success).toBe(true);
    const mine = farmerList.body.items.find((i: { id: string }) => i.id === created.body.id);
    expect(new URL(mine.imageUrl as string).searchParams.get('sig')).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(farmerList.body)).not.toContain(`"${first.storageKey}"`);

    // Replace: a different admin may replace it with their OWN upload.
    const second = await upload(tohfaAdmin);
    const replaced = await request(app).patch(`/v1/admin/crop-master/${created.body.id as string}`).set(tohfaAdmin).send({ imageUploadId: second.id });
    expect(replaced.status).toBe(200);
    expect(new URL(replaced.body.imageUrl as string).pathname).toBe(`/storage/${second.storageKey}`);
    expect(await imageKeyOf(created.body.id as string)).toBe(second.storageKey);
    const replaceAudit = await pool.query<{ before: Record<string, unknown>; after: Record<string, unknown>; changed_fields: string[] }>(
      `SELECT before, after, changed_fields FROM audit_log WHERE entity_id = $1 AND action_code = 'crop_taxonomy.crop_master.update' ORDER BY created_at DESC LIMIT 1`,
      [created.body.id],
    );
    expect(replaceAudit.rows[0]!.before['imageKey']).toBe(first.storageKey);
    expect(replaceAudit.rows[0]!.after['imageKey']).toBe(second.storageKey);
    expect(replaceAudit.rows[0]!.changed_fields).toContain('imageKey');
    // The replaced object is not deleted synchronously.
    expect(await defaultBlobStorage.download(first.storageKey)).not.toBeNull();

    // Remove.
    const removed = await request(app).patch(`/v1/admin/crop-master/${created.body.id as string}`).set(tohfaAdmin).send({ imageUploadId: null });
    expect(removed.status).toBe(200);
    expect(removed.body.imageUrl).toBeNull();
    expect(await imageKeyOf(created.body.id as string)).toBeNull();
  });

  it("BR-263l: another admin's upload, a LISTING_PHOTO upload and a signed-but-never-PUT upload are 422 and nothing changes", async (ctx) => {
    if (!ready) ctx.skip();
    const slug = `br263-${newId().slice(0, 8)}`;
    const created = await request(app).post('/v1/admin/crop-master').set(tohfaAdmin).send({ slug, name: `BR-263 ${slug}`, categoryId: await categoryId() });
    expect(created.status).toBe(201);
    createdCropIds.push(created.body.id as string);
    expect(created.body.imageUrl).toBeNull();

    const foreign = await upload(superAdmin);
    const listingPhoto = await upload(tohfaAdmin, { purpose: 'LISTING_PHOTO' });
    const neverPut = await upload(tohfaAdmin, { put: false });
    for (const bad of [foreign.id, listingPhoto.id, neverPut.id, newId()]) {
      const res = await request(app).patch(`/v1/admin/crop-master/${created.body.id as string}`).set(tohfaAdmin).send({ imageUploadId: bad });
      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(res.body.errors).toHaveProperty(['body.imageUploadId']);
    }
    expect(await imageKeyOf(created.body.id as string)).toBeNull();

    // On create the refusal leaves no crop behind either.
    const slug2 = `br263-${newId().slice(0, 8)}`;
    const refused = await request(app)
      .post('/v1/admin/crop-master')
      .set(tohfaAdmin)
      .send({ slug: slug2, name: 'Refused', categoryId: await categoryId(), imageUploadId: foreign.id });
    expect(refused.status).toBe(422);
    expect((await pool.query('SELECT 1 FROM crop_master WHERE slug = $1', [slug2])).rowCount).toBe(0);
  });

  it('BR-263m: non-admins are 403 for CROP_IMAGE signing and for setting a crop image; a PDF CROP_IMAGE is 422', async (ctx) => {
    if (!ready) ctx.skip();
    const others = [
      farmer,
      bearer(newId(), [{ code: RoleCode.CUSTOMER }], { customerId: IDS.customer }),
      bearer(newId(), [{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }]),
      bearer(newId(), [{ code: RoleCode.FARMER_ADMIN }]),
    ];
    for (const auth of others) {
      const sign = await request(app).post('/v1/uploads/sign').set(auth).send({ purpose: 'CROP_IMAGE', contentType: 'image/jpeg', sizeBytes: 1000 });
      expect(sign.status).toBe(403);
      expect(sign.body.code).toBe('FORBIDDEN');
      expect((await request(app).patch(`/v1/admin/crop-master/${newId()}`).set(auth).send({ imageUploadId: newId() })).status).toBe(403);
    }
    const pdf = await request(app).post('/v1/uploads/sign').set(superAdmin).send({ purpose: 'CROP_IMAGE', contentType: 'application/pdf', sizeBytes: 1000 });
    expect(pdf.status).toBe(422);
    expect(pdf.body.errors).toHaveProperty(['body.contentType']);
  });

  it('BR-263n: the catalog and Create Listing queries select the crop image key and run against the real schema', async (ctx) => {
    if (!ready) ctx.skip();
    // No stock in a bare test DB, so these prove the SQL (cm.image_key) and the response shape.
    const products = await catalogService.listProducts({ limit: 5, sort: 'NAME_ASC' });
    for (const item of products.items) expect(item).toHaveProperty('imageUrl');
    await expect(catalogService.searchCatalog({ q: 'a', limit: 5 })).resolves.toHaveProperty('items');
    await expect(catalogService.getCatalogHome()).resolves.toHaveProperty('featured');
    await expect(listingsRepo.listGrowableCrops(pool, newId(), ['GROWING'])).resolves.toEqual([]);
  });
});
