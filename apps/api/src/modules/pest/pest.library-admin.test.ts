/**
 * BR-308 — pest library entries are edited and retired (never deleted); the
 * crop link is a real reference to crop_master and `pest_library.crops`
 * (text[]) is kept in step with it.
 *
 * Two layers, as everywhere in this module:
 *  - unit tests of the admin catalog service against a fake repo (no I/O):
 *    the rules that must refuse BEFORE anything is written;
 *  - HTTP integration tests (describeIfDatabase) through the real app, for
 *    permissions, retire visibility on the farmer and admin reads, the crop
 *    links as stored in Postgres, and the farmer allow-list.
 *
 * Integration rows are committed (the HTTP layer opens its own transactions),
 * so every name is unique per run and afterAll removes what it can.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { aScope, describeIfDatabase, newId } from '../../test/factories.js';
import { createPestAdminCatalogService } from './pest.admin-catalog.service.js';
import type { PestAdminCatalogRepo } from './pest.admin-catalog.repo.js';
import { updateAdminPestBody } from './pest.admin-catalog.schema.js';

// ---------------------------------------------------------------------------
// unit — the refusals happen before any write
// ---------------------------------------------------------------------------

const ADMIN_SCOPE = aScope({
  level: ScopeLevel.ALL,
  permission: 'pest.library.manage',
  roleCode: RoleCode.SUPER_ADMIN,
});

/** Every repo method throws unless the test overrides it: an unexpected write fails loudly. */
function strictRepo(overrides: Partial<PestAdminCatalogRepo>): PestAdminCatalogRepo {
  return new Proxy(overrides as PestAdminCatalogRepo, {
    get(target, prop: string) {
      const value = (target as unknown as Record<string, unknown>)[prop];
      if (value !== undefined) return value;
      return () => {
        throw new Error(`unexpected repo call: ${prop}`);
      };
    },
  });
}

const noDb = {} as Executor;
const runTx = async <T>(fn: (tx: Executor) => Promise<T>): Promise<T> => fn(noDb);

async function expectAppError(promise: Promise<unknown>, code: string, status: number): Promise<void> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).code).toBe(code);
  expect((err as AppError).status).toBe(status);
}

describe('BR-308 admin pest service (unit)', () => {
  it('BR-308a: PATCH body must carry at least one field and no unknown key', () => {
    expect(updateAdminPestBody.safeParse({}).success).toBe(false);
    expect(updateAdminPestBody.safeParse({ deletedAt: null }).success).toBe(false);
    expect(updateAdminPestBody.safeParse({ scientificName: null }).success).toBe(true);
    expect(updateAdminPestBody.safeParse({ isActive: false }).success).toBe(true);
    // Required fields cannot be cleared.
    expect(updateAdminPestBody.safeParse({ name: null }).success).toBe(false);
  });

  it('BR-308a: PATCH of an unknown id is 404 and writes nothing', async () => {
    const svc = createPestAdminCatalogService({
      db: noDb,
      runTx,
      repo: strictRepo({ findPestById: async () => null }),
    });
    await expectAppError(svc.updatePest(ADMIN_SCOPE, newId(), { riskLevel: 'High' }), 'NOT_FOUND', 404);
  });

  it('BR-308c: sending both cropIds and crops is 422 before anything is written', async () => {
    const svc = createPestAdminCatalogService({ db: noDb, runTx, repo: strictRepo({}) });
    await expectAppError(
      svc.createPest(ADMIN_SCOPE, {
        name: 'Both Fields Pest',
        category: 'Pest',
        riskLevel: 'Medium',
        crops: ['Carrot'],
        cropIds: [newId()],
        symptoms: [],
        organicTreatments: [],
        prevention: [],
      }),
      'VALIDATION_FAILED',
      422,
    );
  });
});

// ---------------------------------------------------------------------------
// integration — through the real app
// ---------------------------------------------------------------------------

function randomMobile(): string {
  return `+917${Math.floor(100000000 + Math.random() * 899999999)}`;
}

describeIfDatabase('BR-308 pest library admin HTTP (integration)', () => {
  let server: Server;
  let ready = false;
  const run = newId().slice(0, 8);

  const superAdminId = newId();
  const farmerUserId = newId();
  const farmerId = newId();
  const cleanup = { pestIds: [] as string[], cropIds: [] as string[], userIds: [superAdminId, farmerUserId] };

  let saToken = '';
  let farmerToken = '';

  async function insertCrop(name: string, deleted = false): Promise<string> {
    const category = await pool.query<{ id: string }>('SELECT id FROM categories ORDER BY created_at LIMIT 1');
    const id = newId();
    await pool.query(
      `INSERT INTO crop_master (id, slug, name, category_id, deleted_at)
       VALUES ($1, $2, $3, $4, CASE WHEN $5::boolean THEN now() END)`,
      [id, `br308-${id.slice(0, 8)}`, name, category.rows[0]!.id, deleted],
    );
    cleanup.cropIds.push(id);
    return id;
  }

  function pestBody(name: string, extra: Record<string, unknown> = {}) {
    return { name, category: 'Pest', riskLevel: 'Medium', symptoms: ['Holes in leaves'], ...extra };
  }

  async function createPest(name: string, extra: Record<string, unknown> = {}) {
    const res = await request(server)
      .post('/v1/admin/pest-library')
      .set('Authorization', `Bearer ${saToken}`)
      .send(pestBody(name, extra));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    cleanup.pestIds.push(res.body.id);
    return res.body as { id: string; crops: string[]; cropIds: string[]; isActive: boolean };
  }

  async function linkedCropIds(pestId: string): Promise<string[]> {
    const res = await pool.query<{ crop_id: string }>(
      `SELECT crop_id FROM pest_library_crops WHERE pest_library_id = $1 ORDER BY crop_id`,
      [pestId],
    );
    return res.rows.map((r) => r.crop_id);
  }

  beforeAll(async () => {
    try {
      await pool.query('SELECT 1 FROM pest_library_crops LIMIT 0');
      ready = true;
    } catch {
      return;
    }
    server = createApp().listen(0);
    await pool.query(
      `INSERT INTO users (id, full_name, mobile, user_type, status) VALUES
         ($1, 'BR308 Super Admin', $2, 'ADMIN', 'ACTIVE'),
         ($3, 'BR308 Farmer', $4, 'FARMER', 'ACTIVE')`,
      [superAdminId, randomMobile(), farmerUserId, randomMobile()],
    );
    saToken = signAccessToken({ sub: superAdminId, roles: [{ code: RoleCode.SUPER_ADMIN }], farmerId: null, customerId: null });
    farmerToken = signAccessToken({ sub: farmerUserId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null });
  });

  afterAll(async () => {
    if (!ready) return;
    server?.close();
    await pool.query(`DELETE FROM pest_library WHERE id = ANY($1::uuid[])`, [cleanup.pestIds]).catch(() => undefined);
    await pool.query(`DELETE FROM crop_master WHERE id = ANY($1::uuid[])`, [cleanup.cropIds]).catch(() => undefined);
    await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [cleanup.userIds]).catch(() => undefined);
  });

  it('BR-308a: PATCH edits fields and writes the audit row; duplicate name 409; unknown id 404; farmer 403', async (ctx) => {
    if (!ready) return ctx.skip();
    const a = await createPest(`BR308a Beetle ${run}`, { scientificName: 'Coleoptera', phiDays: 7 });
    const b = await createPest(`BR308a Weevil ${run}`);

    const patched = await request(server)
      .patch(`/v1/admin/pest-library/${a.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ name: `BR308a Leaf Beetle ${run}`, scientificName: null, phiDays: null, symptoms: ['Skeletonised leaves'], riskLevel: 'High' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body).toMatchObject({
      id: a.id,
      name: `BR308a Leaf Beetle ${run}`,
      scientificName: null,
      phiDays: null,
      symptoms: ['Skeletonised leaves'],
      riskLevel: 'High',
      isActive: true,
      cropIds: [],
    });
    expect(patched.body.updatedAt).toEqual(expect.any(String));

    const audit = await pool.query<{ actor_id: string; before: { name: string }; after: { name: string; cropIds: string[] } }>(
      `SELECT actor_id, before, after FROM audit_log
        WHERE entity_type = 'pest_library' AND entity_id = $1 AND action_code = 'pest.library.update'`,
      [a.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]!.actor_id).toBe(superAdminId);
    expect(audit.rows[0]!.before.name).toBe(`BR308a Beetle ${run}`);
    expect(audit.rows[0]!.after.name).toBe(`BR308a Leaf Beetle ${run}`);
    expect(audit.rows[0]!.after.cropIds).toEqual([]);

    // Another entry's name, different case -> 409.
    const dup = await request(server)
      .patch(`/v1/admin/pest-library/${a.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ name: `br308a weevil ${run}`.toUpperCase() });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('CONFLICT');

    // Its own name in another case is not a clash.
    const ownName = await request(server)
      .patch(`/v1/admin/pest-library/${b.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ name: `BR308A WEEVIL ${run}` });
    expect(ownName.status).toBe(200);

    const unknown = await request(server)
      .patch(`/v1/admin/pest-library/${newId()}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ riskLevel: 'Low' });
    expect(unknown.status).toBe(404);

    const farmerPatch = await request(server)
      .patch(`/v1/admin/pest-library/${a.id}`)
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ riskLevel: 'Low' });
    expect(farmerPatch.status).toBe(403);
  });

  it('BR-308b: a retired entry leaves the farmer list and detail but stays in the admin detail and the includeInactive list; reactivation restores it', async (ctx) => {
    if (!ready) return ctx.skip();
    const name = `BR308b Thrips ${run}`;
    const pest = await createPest(name);

    const farmerList = async () =>
      (await request(server).get('/v1/pest-library').query({ q: name }).set('Authorization', `Bearer ${farmerToken}`)).body
        .items as Array<{ id: string }>;
    const adminList = async (includeInactive?: 'true' | 'false') =>
      (
        await request(server)
          .get('/v1/admin/pest-library')
          .query({ search: name, ...(includeInactive !== undefined ? { includeInactive } : {}) })
          .set('Authorization', `Bearer ${saToken}`)
      ).body.items as Array<{ id: string; isActive: boolean }>;

    expect((await farmerList()).map((e) => e.id)).toEqual([pest.id]);

    const retire = await request(server)
      .patch(`/v1/admin/pest-library/${pest.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ isActive: false });
    expect(retire.status).toBe(200);
    expect(retire.body.isActive).toBe(false);

    expect(await farmerList()).toEqual([]);
    expect((await request(server).get(`/v1/pest-library/${pest.id}`).set('Authorization', `Bearer ${farmerToken}`)).status).toBe(404);

    const adminDetail = await request(server).get(`/v1/admin/pest-library/${pest.id}`).set('Authorization', `Bearer ${saToken}`);
    expect(adminDetail.status).toBe(200);
    expect(adminDetail.body).toMatchObject({ id: pest.id, isActive: false });

    expect(await adminList()).toEqual([]);
    expect(await adminList('false')).toEqual([]);
    expect((await adminList('true')).map((e) => [e.id, e.isActive])).toEqual([[pest.id, false]]);

    const reactivate = await request(server)
      .patch(`/v1/admin/pest-library/${pest.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ isActive: true });
    expect(reactivate.status).toBe(200);
    expect((await farmerList()).map((e) => e.id)).toEqual([pest.id]);

    // Farmer detail is an allow-list: cropIds yes, isActive never.
    const detail = await request(server).get(`/v1/pest-library/${pest.id}`).set('Authorization', `Bearer ${farmerToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.cropIds).toEqual([]);
    expect(detail.body).not.toHaveProperty('isActive');
    expect(Object.keys(detail.body).sort()).toEqual(
      [
        'id', 'name', 'scientificName', 'category', 'riskLevel', 'crops', 'cropIds', 'season', 'symptoms',
        'organicTreatments', 'prevention', 'recommendedTreatment', 'intervalDays', 'phiDays', 'createdAt', 'updatedAt',
      ].sort(),
    );
  });

  it('BR-308c: cropIds replace the links and rewrite crops to the crop names; unknown crop id 422; crops names link by name; both together 422', async (ctx) => {
    if (!ready) return ctx.skip();
    const zeta = `Zeta Crop ${run}`;
    const alpha = `Alpha Crop ${run}`;
    const zetaId = await insertCrop(zeta);
    const alphaId = await insertCrop(alpha);
    const deletedId = await insertCrop(`Gone Crop ${run}`, true);

    const pest = await createPest(`BR308c Aphid ${run}`, { cropIds: [zetaId, alphaId] });
    expect(pest.crops).toEqual([alpha, zeta]);
    expect(pest.cropIds).toEqual([alphaId, zetaId]);
    expect(await linkedCropIds(pest.id)).toEqual([alphaId, zetaId].sort());

    const narrowed = await request(server)
      .patch(`/v1/admin/pest-library/${pest.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ cropIds: [zetaId] });
    expect(narrowed.status).toBe(200);
    expect(narrowed.body.crops).toEqual([zeta]);
    expect(narrowed.body.cropIds).toEqual([zetaId]);
    expect(await linkedCropIds(pest.id)).toEqual([zetaId]);
    const audit = await pool.query<{ before: { cropIds: string[] }; after: { cropIds: string[]; crops: string[] } }>(
      `SELECT before, after FROM audit_log WHERE entity_id = $1 AND action_code = 'pest.library.update' ORDER BY created_at DESC LIMIT 1`,
      [pest.id],
    );
    expect(audit.rows[0]!.before.cropIds).toEqual([alphaId, zetaId]);
    expect(audit.rows[0]!.after).toMatchObject({ cropIds: [zetaId], crops: [zeta] });

    for (const bad of [[newId()], [deletedId], [zetaId, newId()]]) {
      const res = await request(server)
        .patch(`/v1/admin/pest-library/${pest.id}`)
        .set('Authorization', `Bearer ${saToken}`)
        .send({ cropIds: bad });
      expect(res.status, JSON.stringify(bad)).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
    expect(await linkedCropIds(pest.id)).toEqual([zetaId]);
    const badCreate = await request(server)
      .post('/v1/admin/pest-library')
      .set('Authorization', `Bearer ${saToken}`)
      .send(pestBody(`BR308c Bad ${run}`, { cropIds: [newId()] }));
    expect(badCreate.status).toBe(422);

    // Legacy names: stored as sent, linked where a crop master name matches (case-insensitive, trimmed).
    const legacy = await createPest(`BR308c Mite ${run}`, { crops: [alpha.toUpperCase(), `Unknown Crop ${run}`] });
    expect(legacy.crops).toEqual([alpha.toUpperCase(), `Unknown Crop ${run}`]);
    expect(legacy.cropIds).toEqual([alphaId]);
    expect(await linkedCropIds(legacy.id)).toEqual([alphaId]);

    const relinked = await request(server)
      .patch(`/v1/admin/pest-library/${legacy.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ crops: [zeta.toLowerCase()] });
    expect(relinked.status).toBe(200);
    expect(relinked.body.crops).toEqual([zeta.toLowerCase()]);
    expect(relinked.body.cropIds).toEqual([zetaId]);

    const both = await request(server)
      .patch(`/v1/admin/pest-library/${legacy.id}`)
      .set('Authorization', `Bearer ${saToken}`)
      .send({ crops: [zeta], cropIds: [zetaId] });
    expect(both.status).toBe(422);
    const bothCreate = await request(server)
      .post('/v1/admin/pest-library')
      .set('Authorization', `Bearer ${saToken}`)
      .send(pestBody(`BR308c Both ${run}`, { crops: [zeta], cropIds: [zetaId] }));
    expect(bothCreate.status).toBe(422);
  });

  it('BR-308d: ?crop= matches by linked crop name and by legacy text', async (ctx) => {
    if (!ready) return ctx.skip();
    const cropName = `Linked Crop ${run}`;
    const cropId = await insertCrop(cropName);

    // Linked through the API: crops text is also rewritten.
    const viaApi = await createPest(`BR308d Borer ${run}`, { cropIds: [cropId] });
    // Linked in the table only, text says something else: proves the link alone matches.
    const linkOnly = newId();
    cleanup.pestIds.push(linkOnly);
    await pool.query(
      `INSERT INTO pest_library (id, name, category, risk_level, crops) VALUES ($1, $2, 'Pest', 'Low', ARRAY['Something Else'])`,
      [linkOnly, `BR308d Link Only ${run}`],
    );
    await pool.query(`INSERT INTO pest_library_crops (pest_library_id, crop_id) VALUES ($1, $2)`, [linkOnly, cropId]);
    // Legacy text only, no link.
    const legacyName = `Legacy Only Crop ${run}`;
    const textOnly = newId();
    cleanup.pestIds.push(textOnly);
    await pool.query(
      `INSERT INTO pest_library (id, name, category, risk_level, crops) VALUES ($1, $2, 'Pest', 'Low', ARRAY[$3])`,
      [textOnly, `BR308d Text Only ${run}`, legacyName],
    );

    const byLinked = await request(server)
      .get('/v1/pest-library')
      .query({ crop: cropName.toLowerCase() })
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(byLinked.status).toBe(200);
    expect(byLinked.body.items.map((e: { id: string }) => e.id).sort()).toEqual([viaApi.id, linkOnly].sort());
    const linkOnlyItem = byLinked.body.items.find((e: { id: string }) => e.id === linkOnly);
    expect(linkOnlyItem.cropIds).toEqual([cropId]);

    const byText = await request(server)
      .get('/v1/pest-library')
      .query({ crop: legacyName.toUpperCase() })
      .set('Authorization', `Bearer ${farmerToken}`);
    expect(byText.body.items.map((e: { id: string }) => e.id)).toEqual([textOnly]);

    // Admin cropId filter reads the links.
    const adminByCrop = await request(server)
      .get('/v1/admin/pest-library')
      .query({ cropId, limit: 100 })
      .set('Authorization', `Bearer ${saToken}`);
    expect(adminByCrop.status).toBe(200);
    expect(adminByCrop.body.items.map((e: { id: string }) => e.id).sort()).toEqual([viaApi.id, linkOnly].sort());
  });
});
