/**
 * BR-332 Tip of the Day (unit). Service against an in-memory repo and blob storage; the router
 * gate through supertest (refused before any SQL). No database is needed.
 *
 *   BR-332a  only `daily_tips.manage` (SUPER_ADMIN, TOHFA_ADMIN) may list all / create / edit / delete
 *   BR-332b  a farmer sees only ACTIVE tips, at most 10, in display order, allow-listed fields only
 *   BR-332c  the photo is stored by upload id (purpose DAILY_TIP_IMAGE, the caller's own, a real
 *            image, EXIF stripped) and served only as a short-lived signed URL
 *   BR-332d  every mutation writes an audit_log row in the same transaction; unknown id is 404
 */
import type { Server } from 'node:http';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { aFarmer, anActor, aScope, IDS, newId } from '../../test/factories.js';
import type { UploadRow, UploadsRepo } from '../uploads/uploads.repo.js';
import { createUploadsService } from '../uploads/uploads.service.js';
import type { DailyTipRow, DailyTipsRepo, InsertDailyTip, UpdateDailyTipPatch } from './daily-tips.repo.js';
import {
  createDailyTipBody,
  dailyTipAdmin,
  farmerDailyTip,
  FARMER_DAILY_TIPS_MAX,
  updateDailyTipBody,
} from './daily-tips.schema.js';
import { createDailyTipsService } from './daily-tips.service.js';

const ADMIN = IDS.userTohfaAdmin;
const OTHER_ADMIN = IDS.userSuperAdmin;

const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'daily_tips.manage',
  roleCode: RoleCode.TOHFA_ADMIN,
  userId: ADMIN,
});
const otherAdminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'daily_tips.manage',
  roleCode: RoleCode.SUPER_ADMIN,
  userId: OTHER_ADMIN,
});
const farmerScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'farmer.learning.view',
  roleCode: RoleCode.FARMER,
  userId: newId(),
  farmerId: IDS.farmer,
});

async function realJpeg(withExif = false): Promise<Buffer> {
  const img = sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 20, g: 140, b: 60 } } });
  return (withExif ? img.withMetadata({ exif: { IFD0: { Make: 'FarmPhone', ImageDescription: 'GPS 11.35, 76.79' } } }) : img)
    .jpeg()
    .toBuffer();
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const outcome = await promise.then(
    () => new Error('expected a rejection'),
    (e: unknown) => e,
  );
  if (!(outcome instanceof AppError)) throw outcome;
  return outcome;
}

function expectSignedUrlFor(url: string | null | undefined, key: string): void {
  expect(url).toEqual(expect.any(String));
  const parsed = new URL(url!);
  expect(parsed.pathname).toBe(`/storage/${key}`);
  expect(parsed.searchParams.get('sig')).toMatch(/^[0-9a-f]{16,}$/);
  const ttlMs = Date.parse(parsed.searchParams.get('expires') ?? '') - Date.now();
  expect(ttlMs).toBeGreaterThan(0);
  expect(ttlMs).toBeLessThanOrEqual(15 * 60_000 + 1000);
}

/** An in-memory daily_tips table that mirrors the real repo's ordering and photo join. */
function fakeRepo(uploads: Map<string, UploadRow>) {
  const rows = new Map<string, Omit<DailyTipRow, 'image_storage_key'>>();
  const calls: string[] = [];
  let clock = Date.parse('2026-12-01T00:00:00.000Z');

  const withKey = (r: Omit<DailyTipRow, 'image_storage_key'>): DailyTipRow => ({
    ...r,
    image_storage_key: r.image_upload_id === null ? null : (uploads.get(r.image_upload_id)?.storage_key ?? null),
  });
  const ordered = (): DailyTipRow[] =>
    [...rows.values()]
      .sort((a, b) => a.sort_order - b.sort_order || b.created_at.getTime() - a.created_at.getTime())
      .map(withKey);

  const repo: DailyTipsRepo = {
    async listAll() {
      calls.push('listAll');
      return ordered();
    },
    async listActive(_db, limit) {
      calls.push(`listActive:${limit}`);
      return ordered()
        .filter((r) => r.is_active)
        .slice(0, limit);
    },
    async lockById(_db, id) {
      calls.push('lockById');
      const r = rows.get(id);
      return r === undefined ? null : withKey(r);
    },
    async insert(_db, row: InsertDailyTip) {
      calls.push('insert');
      clock += 1000;
      const r = {
        id: newId(),
        title: row.title,
        body: row.body,
        title_ta: row.titleTa,
        body_ta: row.bodyTa,
        image_upload_id: row.imageUploadId,
        is_active: row.isActive,
        sort_order: row.sortOrder,
        created_by: row.createdBy,
        created_at: new Date(clock),
        updated_at: new Date(clock),
      };
      rows.set(r.id, r);
      return withKey(r);
    },
    async update(_db, id, patch: UpdateDailyTipPatch) {
      calls.push('update');
      const r = rows.get(id)!;
      const next = {
        ...r,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.body !== undefined ? { body: patch.body } : {}),
        ...(patch.titleTa !== undefined ? { title_ta: patch.titleTa } : {}),
        ...(patch.bodyTa !== undefined ? { body_ta: patch.bodyTa } : {}),
        ...(patch.imageUploadId !== undefined ? { image_upload_id: patch.imageUploadId } : {}),
        ...(patch.isActive !== undefined ? { is_active: patch.isActive } : {}),
        ...(patch.sortOrder !== undefined ? { sort_order: patch.sortOrder } : {}),
        updated_at: new Date(clock + 500),
      };
      rows.set(id, next);
      return withKey(next);
    },
    async delete(_db, id) {
      calls.push('delete');
      return rows.delete(id);
    },
  };
  return { rows, calls, repo };
}

function setup() {
  const storage = new InMemoryBlobStorage('http://api.test');
  const uploads = new Map<string, UploadRow>();
  const uploadsFake: Pick<UploadsRepo, 'findById'> = { findById: async (_db, id) => uploads.get(id) ?? null };
  const data = fakeRepo(uploads);
  const audits: unknown[][] = [];
  let txOpen = false;
  const auditInTx: boolean[] = [];
  const tx: Executor = {
    query: (async (text: string, params: unknown[] = []) => {
      if (text.includes('INSERT INTO audit_log')) {
        audits.push(params);
        auditInTx.push(txOpen);
      }
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  };
  const service = createDailyTipsService({
    repo: data.repo,
    db: tx,
    runTx: async (fn) => {
      txOpen = true;
      try {
        return await fn(tx);
      } finally {
        txOpen = false;
      }
    },
    storage,
    imageStorage: storage,
    uploads: uploadsFake,
  });

  async function addUpload(overrides: Partial<UploadRow> = {}, bytes: Buffer | null | 'jpeg' = 'jpeg'): Promise<UploadRow> {
    const row: UploadRow = {
      id: newId(),
      storage_key: `daily_tip_image/${newId()}.jpg`,
      bucket: 'test',
      mime_type: 'image/jpeg',
      size_bytes: '1000',
      checksum: null,
      entity_type: null,
      entity_id: null,
      is_public: false,
      uploaded_by: ADMIN,
      created_at: new Date(),
      ...overrides,
    };
    uploads.set(row.id, row);
    if (bytes !== null) await storage.upload(row.storage_key, bytes === 'jpeg' ? await realJpeg() : bytes, row.mime_type);
    return row;
  }
  return { storage, data, audits, auditInTx, service, addUpload };
}

/** audit_log params: [actor, actorType, role, action, entityType, entityId, wh, outcome, before, after, changedFields, ...] */
const auditAction = (a: unknown[]) => a[3] as string;
const auditEntity = (a: unknown[]) => a[5] as string;
const auditBefore = (a: unknown[]) => (a[8] === null ? null : (JSON.parse(a[8] as string) as Record<string, unknown>));
const auditAfter = (a: unknown[]) => (a[9] === null ? null : (JSON.parse(a[9] as string) as Record<string, unknown>));

const base = { title: 'Mulch your beds', body: 'A layer of dry leaves keeps the soil moist through the dry spell.' };

describe('BR-332 daily tip request schemas', () => {
  it('BR-332: title is capped at 120 and body at 600; both are required on create', () => {
    expect(createDailyTipBody.safeParse(base).success).toBe(true);
    expect(createDailyTipBody.safeParse({ ...base, title: 'x'.repeat(121) }).success).toBe(false);
    expect(createDailyTipBody.safeParse({ ...base, body: 'x'.repeat(601) }).success).toBe(false);
    expect(createDailyTipBody.safeParse({ title: base.title }).success).toBe(false);
    expect(createDailyTipBody.safeParse({ ...base, unknown: 1 }).success).toBe(false);
  });

  it('BR-332: a patch must change at least one field; imageUploadId may be null', () => {
    expect(updateDailyTipBody.safeParse({}).success).toBe(false);
    expect(updateDailyTipBody.safeParse({ imageUploadId: null }).success).toBe(true);
    expect(updateDailyTipBody.safeParse({ isActive: false }).success).toBe(true);
  });
});

describe('BR-332 daily tips service (unit)', () => {
  it('BR-332c: create with an own DAILY_TIP_IMAGE stores the upload id and returns a signed imageUrl, never the key', async () => {
    const { service, data, addUpload, audits, auditInTx } = setup();
    const up = await addUpload();
    const tip = await service.create(adminScope, { ...base, imageUploadId: up.id, titleTa: 'மூடாக்கு' });

    expect(dailyTipAdmin.safeParse(tip).success).toBe(true);
    expect(tip.imageUploadId).toBe(up.id);
    expectSignedUrlFor(tip.imageUrl, up.storage_key);
    expect(tip).toMatchObject({ title: base.title, titleTa: 'மூடாக்கு', bodyTa: null, isActive: true, sortOrder: 0 });
    expect(JSON.stringify(tip)).not.toContain('"storageKey"');
    expect(data.rows.get(tip.id)!.image_upload_id).toBe(up.id);

    // BR-332d: one audit row, in the transaction, recording the upload id (not a signed URL).
    expect(audits).toHaveLength(1);
    expect(auditInTx).toEqual([true]);
    expect(auditAction(audits[0]!)).toBe('daily_tip.create');
    expect(auditEntity(audits[0]!)).toBe(tip.id);
    expect(auditAfter(audits[0]!)).toMatchObject({ imageUploadId: up.id, title: base.title });
    expect(JSON.stringify(auditAfter(audits[0]!))).not.toContain('sig=');
  });

  it('BR-332c: create without a photo has imageUrl null', async () => {
    const { service } = setup();
    const tip = await service.create(adminScope, base);
    expect(tip.imageUrl).toBeNull();
    expect(tip.imageUploadId).toBeNull();
  });

  it("BR-332c: refuses another user's upload, a wrong purpose, a PDF and an unfinished upload with 422 on body.imageUploadId, writing nothing", async () => {
    const { service, data, addUpload, audits } = setup();
    const cases = [
      await addUpload({ uploaded_by: OTHER_ADMIN }),
      await addUpload({ storage_key: `article_image/${newId()}.jpg` }),
      await addUpload({ mime_type: 'application/pdf', storage_key: `daily_tip_image/${newId()}.pdf` }, Buffer.from('%PDF-1.4')),
      await addUpload({}, null),
    ];
    for (const up of cases) {
      const err = await rejection(service.create(adminScope, { ...base, imageUploadId: up.id }));
      expect(err.status).toBe(422);
      expect(err.code).toBe('VALIDATION_FAILED');
      expect(err.errors).toHaveProperty(['body.imageUploadId']);
    }
    const unknown = await rejection(service.create(adminScope, { ...base, imageUploadId: newId() }));
    expect(unknown.status).toBe(422);
    expect(data.rows.size).toBe(0);
    expect(audits).toHaveLength(0);
  });

  it('BR-332c: a photo that still carries EXIF is stripped in storage before it is attached (BR-16)', async () => {
    const { service, storage, addUpload } = setup();
    const up = await addUpload({}, await realJpeg(true));
    expect((await sharp((await storage.download(up.storage_key))!).metadata()).exif).toBeDefined();
    await service.create(adminScope, { ...base, imageUploadId: up.id });
    expect((await sharp((await storage.download(up.storage_key))!).metadata()).exif).toBeUndefined();
  });

  it('BR-332c: PATCH imageUploadId null removes the photo; a new own upload replaces it; keeping a colleague\'s photo is allowed', async () => {
    const { service, addUpload, audits } = setup();
    const first = await addUpload();
    const tip = await service.create(adminScope, { ...base, imageUploadId: first.id });

    // A second admin edits only the text: the colleague's photo is kept without re-checking.
    const edited = await service.update(otherAdminScope, tip.id, { title: 'Mulch early', imageUploadId: first.id });
    expect(edited.imageUploadId).toBe(first.id);
    expect(edited.title).toBe('Mulch early');

    const removed = await service.update(adminScope, tip.id, { imageUploadId: null });
    expect(removed.imageUploadId).toBeNull();
    expect(removed.imageUrl).toBeNull();

    const second = await addUpload();
    const replaced = await service.update(adminScope, tip.id, { imageUploadId: second.id });
    expectSignedUrlFor(replaced.imageUrl, second.storage_key);

    // A NEW photo must still be the caller's own.
    const foreign = await addUpload({ uploaded_by: ADMIN });
    const err = await rejection(service.update(otherAdminScope, tip.id, { imageUploadId: foreign.id }));
    expect(err.status).toBe(422);

    const updates = audits.filter((a) => auditAction(a) === 'daily_tip.update');
    expect(updates).toHaveLength(3);
    expect(auditBefore(updates[1]!)).toMatchObject({ imageUploadId: first.id });
    expect(auditAfter(updates[1]!)).toMatchObject({ imageUploadId: null });
  });

  it('BR-332d: PATCH and DELETE of an unknown id are 404 NOT_FOUND, never 403, and write nothing', async () => {
    const { service, audits } = setup();
    const id = newId();
    const patch = await rejection(service.update(adminScope, id, { title: 'x' }));
    expect(patch.status).toBe(404);
    expect(patch.code).toBe('NOT_FOUND');
    const del = await rejection(service.remove(adminScope, id));
    expect(del.status).toBe(404);
    expect(del.code).toBe('NOT_FOUND');
    expect(audits).toHaveLength(0);
  });

  it('BR-332d: DELETE removes the tip and audits its before image', async () => {
    const { service, data, audits } = setup();
    const tip = await service.create(adminScope, base);
    await service.remove(adminScope, tip.id);
    expect(data.rows.has(tip.id)).toBe(false);
    const del = audits.find((a) => auditAction(a) === 'daily_tip.delete')!;
    expect(auditEntity(del)).toBe(tip.id);
    expect(auditBefore(del)).toMatchObject({ title: base.title });
    expect(auditAfter(del)).toBeNull();
  });

  it('BR-332a: the admin list shows active and inactive tips in sort_order asc, created_at desc', async () => {
    const { service } = setup();
    const a = await service.create(adminScope, { ...base, title: 'A', sortOrder: 1 });
    const b = await service.create(adminScope, { ...base, title: 'B', sortOrder: 0, isActive: false });
    const c = await service.create(adminScope, { ...base, title: 'C', sortOrder: 1 });
    const { items } = await service.list(adminScope);
    expect(items.map((t) => t.id)).toEqual([b.id, c.id, a.id]);
    expect(items.find((t) => t.id === b.id)!.isActive).toBe(false);
  });

  it('BR-332b: a farmer sees only active tips, at most 10, with the allow-listed fields only', async () => {
    const { service, data, addUpload } = setup();
    const up = await addUpload();
    const withPhoto = await service.create(adminScope, { ...base, imageUploadId: up.id });
    const hidden = await service.create(adminScope, { ...base, title: 'Hidden', isActive: false });
    for (let i = 0; i < 12; i += 1) await service.create(adminScope, { ...base, title: `T${i}`, sortOrder: 5 });

    const { items } = await service.listForFarmer(farmerScope);
    expect(data.calls).toContain(`listActive:${FARMER_DAILY_TIPS_MAX}`);
    expect(items).toHaveLength(FARMER_DAILY_TIPS_MAX);
    expect(items.map((t) => t.id)).not.toContain(hidden.id);
    expect(items[0]!.id).toBe(withPhoto.id);
    expectSignedUrlFor(items[0]!.imageUrl, up.storage_key);
    for (const item of items) {
      expect(farmerDailyTip.safeParse(item).success).toBe(true);
      expect(Object.keys(item).sort()).toEqual(['body', 'bodyTa', 'id', 'imageUrl', 'title', 'titleTa']);
    }
  });

  it('BR-332b: deactivating a tip removes it from the farmer feed', async () => {
    const { service } = setup();
    const tip = await service.create(adminScope, base);
    expect((await service.listForFarmer(farmerScope)).items).toHaveLength(1);
    await service.update(adminScope, tip.id, { isActive: false });
    expect((await service.listForFarmer(farmerScope)).items).toHaveLength(0);
  });
});

describe('BR-332 DAILY_TIP_IMAGE upload signing (unit)', () => {
  const repo: UploadsRepo = {
    createUpload: async (_db, p) => ({
      id: newId(),
      storage_key: p.storageKey,
      bucket: 'test',
      mime_type: p.mimeType,
      size_bytes: String(p.sizeBytes),
      checksum: null,
      entity_type: null,
      entity_id: null,
      is_public: p.isPublic ?? false,
      uploaded_by: p.uploadedBy ?? null,
      created_at: new Date(),
    }),
    findByKey: async () => null,
    findById: async () => null,
  };
  const service = createUploadsService(new InMemoryBlobStorage('http://api.test'), repo);

  it('BR-332c: Super and Tohfa Admin sign a DAILY_TIP_IMAGE under daily_tip_image/', async () => {
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      const target = await service.signUpload(anActor({ roles: [{ code: role }] }), {
        purpose: 'DAILY_TIP_IMAGE',
        contentType: 'image/png',
        sizeBytes: 2048,
      });
      expect(target.storageKey).toMatch(/^daily_tip_image\/[0-9a-f-]{36}\.png$/);
    }
  });

  it('BR-332a: a farmer, customer, warehouse admin or Farmer Admin is 403 for DAILY_TIP_IMAGE', async () => {
    const others = [
      aFarmer(),
      anActor({ roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer }),
      anActor({ roles: [{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }] }),
      anActor({ roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: IDS.zoneNorth }] }),
    ];
    for (const actor of others) {
      const err = await rejection(service.signUpload(actor, { purpose: 'DAILY_TIP_IMAGE', contentType: 'image/jpeg', sizeBytes: 2048 }));
      expect(err.status).toBe(403);
    }
  });

  it('BR-332c: DAILY_TIP_IMAGE refuses a PDF with 422 on body.contentType', async () => {
    const err = await rejection(
      service.signUpload(anActor(), { purpose: 'DAILY_TIP_IMAGE', contentType: 'application/pdf', sizeBytes: 2048 }),
    );
    expect(err.status).toBe(422);
    expect(err.errors).toHaveProperty(['body.contentType']);
  });
});

describe('BR-332 daily tips router gate', () => {
  let server: Server;
  const token = (
    roles: Array<{ code: RoleCode; warehouseId?: string; zoneId?: string }>,
    extra: { farmerId?: string; customerId?: string } = {},
  ): string =>
    `Bearer ${signAccessToken({
      sub: IDS.userSuperAdmin,
      roles,
      farmerId: extra.farmerId ?? null,
      customerId: extra.customerId ?? null,
    })}`;

  beforeAll(() => {
    server = createApp().listen(0);
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BR-332a: 401 without a token on every route', async () => {
    const id = newId();
    expect((await request(server).get('/v1/admin/daily-tips')).status).toBe(401);
    expect((await request(server).post('/v1/admin/daily-tips').send(base)).status).toBe(401);
    expect((await request(server).patch(`/v1/admin/daily-tips/${id}`).send({ title: 'x' })).status).toBe(401);
    expect((await request(server).delete(`/v1/admin/daily-tips/${id}`)).status).toBe(401);
    expect((await request(server).get('/v1/farmers/me/daily-tips')).status).toBe(401);
  });

  it('BR-332a: callers without daily_tips.manage are 403 on every admin route, before any SQL', async () => {
    const id = newId();
    for (const auth of [
      token([{ code: RoleCode.FARMER_ADMIN, zoneId: IDS.zoneNorth }]),
      token([{ code: RoleCode.MAIN_WH_ADMIN, warehouseId: IDS.warehouseOoty }]),
      token([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }]),
      token([{ code: RoleCode.FARMER }], { farmerId: IDS.farmer }),
      token([{ code: RoleCode.CUSTOMER }], { customerId: IDS.customer }),
    ]) {
      expect((await request(server).get('/v1/admin/daily-tips').set('Authorization', auth)).status).toBe(403);
      expect((await request(server).post('/v1/admin/daily-tips').set('Authorization', auth).send(base)).status).toBe(403);
      expect(
        (await request(server).patch(`/v1/admin/daily-tips/${id}`).set('Authorization', auth).send({ title: 'x' })).status,
      ).toBe(403);
      expect((await request(server).delete(`/v1/admin/daily-tips/${id}`).set('Authorization', auth)).status).toBe(403);
    }
  });

  it('BR-332b: a customer or warehouse admin cannot read the farmer feed', async () => {
    for (const auth of [
      token([{ code: RoleCode.CUSTOMER }], { customerId: IDS.customer }),
      token([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }]),
    ]) {
      expect((await request(server).get('/v1/farmers/me/daily-tips').set('Authorization', auth)).status).toBe(403);
    }
  });

  it('BR-332a: a malformed body or id is 422 before any SQL', async () => {
    const auth = token([{ code: RoleCode.TOHFA_ADMIN }]);
    const res = await request(server).post('/v1/admin/daily-tips').set('Authorization', auth).send({ title: 'x'.repeat(121), body: 'b' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect((await request(server).delete('/v1/admin/daily-tips/not-a-uuid').set('Authorization', auth)).status).toBe(422);
  });
});
