/**
 * BR-263 (unit): a crop type has one image, uploaded by an admin, served as a signed URL to every
 * role. Service-level, against fakes: no database, an in-memory blob storage.
 *
 * The PostgreSQL + HTTP half (sign -> PUT -> create -> read the signed URL) is
 * crops.image.db.test.ts.
 */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { aFarmer, anActor, aScope, IDS, newId } from '../../test/factories.js';
import { CatalogService, serializeProduct } from '../catalog/catalog.service.js';
import type { CatalogRepo, RawCatalogProductRow } from '../catalog/catalog.repo.js';
import { ListingsService } from '../listings/listings.service.js';
import type { UploadRow, UploadsRepo } from '../uploads/uploads.repo.js';
import { createUploadsService } from '../uploads/uploads.service.js';
import { createCropImageSigner, CROP_IMAGE_READ_URL_TTL_MINUTES } from './cropImage.js';
import type { CropMasterAdminBase, CropsRepo, UpdateCropMasterPatch } from './crops.repo.js';
import { adminCropMasterResponse, cropMasterResponse } from './crops.schema.js';
import { createCropsService, createCropTaxonomyAdminService, type TransactionRunner } from './crops.service.js';

const CATEGORY_ID = '80000000-0000-4000-8000-000000000001';
const CROP_ID = '70000000-0000-4000-8000-0000000000c1';
const ADMIN = IDS.userTohfaAdmin;
const OTHER_ADMIN = IDS.userSuperAdmin;

const adminScope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'admin.crop_taxonomy.manage',
  roleCode: RoleCode.TOHFA_ADMIN,
  userId: ADMIN,
});

const farmerScope: ResolvedScope = aScope({
  level: ScopeLevel.OWN,
  permission: 'farmer.crops.view_own',
  roleCode: RoleCode.FARMER,
  farmerId: IDS.farmer,
  userId: IDS.userFarmer,
});

async function realJpeg(withExif = false): Promise<Buffer> {
  const img = sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 20, g: 140, b: 60 } } });
  return (withExif
    ? img.withMetadata({ exif: { IFD0: { Make: 'FarmPhone', ImageDescription: 'GPS 11.35, 76.79' } } })
    : img
  )
    .jpeg()
    .toBuffer();
}

function baseRow(overrides: Partial<CropMasterAdminBase> = {}): CropMasterAdminBase {
  return {
    id: CROP_ID,
    code: 'CRP-901',
    slug: 'br263-carrot',
    name: 'Carrot',
    nameTa: null,
    categoryId: CATEGORY_ID,
    botanicalName: null,
    defaultUnit: 'kg',
    seasonMonths: null,
    shelfLifeDays: null,
    iconKey: null,
    isActive: true,
    gradeSystem: null,
    durationDays: null,
    storageTemp: null,
    description: null,
    deactivationReason: null,
    createdBy: ADMIN,
    createdByName: 'Tohfa Admin',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: null,
    family: null,
    classification: null,
    variety: null,
    suitableZones: null,
    suitableSoils: null,
    notes: null,
    imageKey: null,
    ...overrides,
  };
}

/** A crop_master fake: only the methods the crop-master services call. */
function fakeCropsRepo(initial: CropMasterAdminBase[] = [baseRow()]) {
  const rows = new Map(initial.map((r) => [r.id, { ...r }]));
  const repo = {
    async listCropMaster() {
      return [...rows.values()].filter((r) => r.isActive).map(({ family: _f, classification: _c, variety: _v, suitableZones: _z, suitableSoils: _s, notes: _n, ...rest }) => rest);
    },
    async listCropMasterAdmin() {
      return [...rows.values()];
    },
    async findCropMasterAdmin(_db: Executor, id: string) {
      const r = rows.get(id);
      return r === undefined ? null : { ...r };
    },
    async findCropMasterBySlug(_db: Executor, slug: string) {
      return [...rows.values()].find((r) => r.slug === slug) ?? null;
    },
    async createCropMaster(_db: Executor, data: Record<string, unknown>) {
      const created = baseRow({
        id: newId(),
        slug: data['slug'] as string,
        name: data['name'] as string,
        imageKey: (data['imageKey'] as string | null | undefined) ?? null,
      });
      rows.set(created.id, created);
      return { ...created };
    },
    async updateCropMaster(_db: Executor, id: string, patch: UpdateCropMasterPatch) {
      const r = rows.get(id);
      if (r === undefined) return null;
      const next = { ...r };
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) (next as Record<string, unknown>)[k] = v;
      rows.set(id, next);
      return { ...next };
    },
    async listOwnMilestoneTemplates() {
      return [];
    },
    async replaceOwnMilestoneTemplate() {},
    async touchCropMaster() {},
  };
  return { rows, repo: repo as unknown as CropsRepo };
}

function recordingTx() {
  const audits: Array<{ sql: string; params: unknown[] }> = [];
  const tx: Executor = {
    query: (async (text: string, params: unknown[] = []) => {
      if (text.includes('INSERT INTO audit_log')) audits.push({ sql: text, params });
      return { rows: [{ id: newId() }], rowCount: 1 };
    }) as unknown as Executor['query'],
  };
  return { tx, audits };
}

/** audit_log params: [actor, actorType, role, action, entityType, entityId, wh, outcome, before, after, changedFields, ...] */
const auditBefore = (a: { params: unknown[] }) => JSON.parse(a.params[8] as string) as Record<string, unknown>;
const auditAfter = (a: { params: unknown[] }) => JSON.parse(a.params[9] as string) as Record<string, unknown>;
const auditChanged = (a: { params: unknown[] }) => a.params[10] as string[] | null;

function uploadRow(overrides: Partial<UploadRow> = {}): UploadRow {
  return {
    id: newId(),
    storage_key: `crop_image/${newId()}.jpg`,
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
}

async function setup(options: { crops?: CropMasterAdminBase[] } = {}) {
  const storage = new InMemoryBlobStorage('http://api.test');
  const deletes: string[] = [];
  const origDelete = storage.delete.bind(storage);
  storage.delete = async (key: string) => {
    deletes.push(key);
    return origDelete(key);
  };
  const uploads = new Map<string, UploadRow>();
  const uploadsFake: Pick<UploadsRepo, 'findById'> = { findById: async (_db, id) => uploads.get(id) ?? null };
  const crops = fakeCropsRepo(options.crops);
  const { tx, audits } = recordingTx();
  const runTx: TransactionRunner = async (fn) => fn(tx);
  const admin = createCropTaxonomyAdminService({ repo: crops.repo, runTx, db: tx, uploads: uploadsFake, storage });
  const farmer = createCropsService({ repo: crops.repo, runTx, db: tx, storage });

  /** Records an upload row and (unless `bytes` is null) puts its bytes in storage. */
  async function addUpload(overrides: Partial<UploadRow> = {}, bytes: Buffer | null | 'jpeg' = 'jpeg'): Promise<UploadRow> {
    const row = uploadRow(overrides);
    uploads.set(row.id, row);
    if (bytes !== null) await storage.upload(row.storage_key, bytes === 'jpeg' ? await realJpeg() : bytes, row.mime_type);
    return row;
  }
  return { storage, deletes, crops, audits, admin, farmer, addUpload };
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
  // The local stand-in mints an ISO expiry (Azure: a SAS `se`); either way it is in the near future.
  const expires = Date.parse(parsed.searchParams.get('expires') ?? '');
  const ttlMs = expires - Date.now();
  expect(ttlMs).toBeGreaterThan(0);
  expect(ttlMs).toBeLessThanOrEqual(CROP_IMAGE_READ_URL_TTL_MINUTES * 60_000 + 1000);
}

describe('BR-263 crop type image (unit)', () => {
  it('BR-263a: create with an own, completed CROP_IMAGE upload stores the key and returns a signed imageUrl', async () => {
    const s = await setup();
    const up = await s.addUpload();
    const created = await s.admin.create(adminScope, {
      slug: 'br263-new',
      name: 'Beans',
      categoryId: CATEGORY_ID,
      defaultUnit: 'kg',
      imageUploadId: up.id,
    });

    expect(adminCropMasterResponse.safeParse(created).success).toBe(true);
    expectSignedUrlFor(created.imageUrl, up.storage_key);
    expect(s.crops.rows.get(created.id)?.imageKey).toBe(up.storage_key);
    // The response is the API contract: never the raw key.
    expect(created).not.toHaveProperty('imageKey');
    expect(JSON.stringify(created)).not.toContain(`"${up.storage_key}"`);

    expect(s.audits).toHaveLength(1);
    expect(auditAfter(s.audits[0]!)['imageKey']).toBe(up.storage_key);
    // A signed URL is a short-lived credential: it is never written to the audit trail.
    expect(auditAfter(s.audits[0]!)).not.toHaveProperty('imageUrl');
  });

  it('BR-263a: create without an image is imageUrl null', async () => {
    const s = await setup();
    const created = await s.admin.create(adminScope, { slug: 'br263-plain', name: 'Plain', categoryId: CATEGORY_ID, defaultUnit: 'kg' });
    expect(created.imageUrl).toBeNull();
    expect(s.crops.rows.get(created.id)?.imageKey).toBeNull();
  });

  it('BR-263b: update with a new upload replaces the image, audits before/after keys, and does not delete the old object', async () => {
    const s = await setup();
    const first = await s.addUpload();
    s.crops.rows.set(CROP_ID, baseRow({ imageKey: first.storage_key }));
    const second = await s.addUpload({ mime_type: 'image/png', storage_key: `crop_image/${newId()}.png` }, await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer());

    const updated = await s.admin.update(adminScope, CROP_ID, { imageUploadId: second.id });

    expectSignedUrlFor(updated.imageUrl, second.storage_key);
    expect(s.crops.rows.get(CROP_ID)?.imageKey).toBe(second.storage_key);
    expect(s.audits).toHaveLength(1);
    expect(auditBefore(s.audits[0]!)['imageKey']).toBe(first.storage_key);
    expect(auditAfter(s.audits[0]!)['imageKey']).toBe(second.storage_key);
    expect(auditAfter(s.audits[0]!)).not.toHaveProperty('imageUploadId');
    expect(auditChanged(s.audits[0]!)).toContain('imageKey');
    // The old object stays: a later sweep removes orphans, never the request.
    expect(s.deletes).toEqual([]);
    expect(await s.storage.download(first.storage_key)).not.toBeNull();
  });

  it('BR-263c: update with imageUploadId null removes the image', async () => {
    const s = await setup();
    const first = await s.addUpload();
    s.crops.rows.set(CROP_ID, baseRow({ imageKey: first.storage_key }));

    const updated = await s.admin.update(adminScope, CROP_ID, { imageUploadId: null });

    expect(updated.imageUrl).toBeNull();
    expect(s.crops.rows.get(CROP_ID)?.imageKey).toBeNull();
    expect(auditBefore(s.audits[0]!)['imageKey']).toBe(first.storage_key);
    expect(auditAfter(s.audits[0]!)['imageKey']).toBeNull();
    expect(s.deletes).toEqual([]);
  });

  it('BR-263c: an update that does not mention the image leaves it alone', async () => {
    const s = await setup();
    const first = await s.addUpload();
    s.crops.rows.set(CROP_ID, baseRow({ imageKey: first.storage_key }));
    const updated = await s.admin.update(adminScope, CROP_ID, { name: 'Carrot (Ooty)' });
    expectSignedUrlFor(updated.imageUrl, first.storage_key);
    expect(s.crops.rows.get(CROP_ID)?.imageKey).toBe(first.storage_key);
  });

  it("BR-263d: another user's upload is 422 on body.imageUploadId and nothing is saved or audited", async () => {
    const s = await setup();
    const foreign = await s.addUpload({ uploaded_by: OTHER_ADMIN });
    const err = await rejection(s.admin.update(adminScope, CROP_ID, { imageUploadId: foreign.id }));
    expect(err.status).toBe(422);
    expect(err.code).toBe('VALIDATION_FAILED');
    expect(err.errors).toHaveProperty('body.imageUploadId');
    expect(s.crops.rows.get(CROP_ID)?.imageKey).toBeNull();
    expect(s.audits).toHaveLength(0);

    const created = await rejection(
      s.admin.create(adminScope, { slug: 'br263-x', name: 'X', categoryId: CATEGORY_ID, defaultUnit: 'kg', imageUploadId: foreign.id }),
    );
    expect(created.status).toBe(422);
    expect([...s.crops.rows.values()].some((r) => r.slug === 'br263-x')).toBe(false);
  });

  it('BR-263d: an upload id that does not exist is the same 422', async () => {
    const s = await setup();
    const err = await rejection(s.admin.update(adminScope, CROP_ID, { imageUploadId: newId() }));
    expect(err.status).toBe(422);
    expect(err.errors).toHaveProperty('body.imageUploadId');
  });

  it('BR-263e: an upload signed for another purpose (LISTING_PHOTO) is 422', async () => {
    const s = await setup();
    const listingPhoto = await s.addUpload({ storage_key: `listing_photo/${newId()}.jpg` });
    const err = await rejection(s.admin.update(adminScope, CROP_ID, { imageUploadId: listingPhoto.id }));
    expect(err.status).toBe(422);
    expect(err.errors).toHaveProperty('body.imageUploadId');
    expect(s.audits).toHaveLength(0);
  });

  it('BR-263f: an upload whose bytes never arrived (signed but not PUT) is 422', async () => {
    const s = await setup();
    const pending = await s.addUpload({}, null);
    const err = await rejection(s.admin.update(adminScope, CROP_ID, { imageUploadId: pending.id }));
    expect(err.status).toBe(422);
    expect(err.errors).toHaveProperty('body.imageUploadId');
    expect(s.crops.rows.get(CROP_ID)?.imageKey).toBeNull();
  });

  it('BR-263f: a non-image upload (PDF row, or image row whose bytes are not an image) is 422', async () => {
    const s = await setup();
    const pdf = await s.addUpload({ mime_type: 'application/pdf', storage_key: `crop_image/${newId()}.pdf` }, Buffer.from('%PDF-1.4 fake'));
    expect((await rejection(s.admin.update(adminScope, CROP_ID, { imageUploadId: pdf.id }))).status).toBe(422);
    const fake = await s.addUpload({}, Buffer.from('definitely not an image'));
    expect((await rejection(s.admin.update(adminScope, CROP_ID, { imageUploadId: fake.id }))).status).toBe(422);
    expect(s.audits).toHaveLength(0);
  });

  it('BR-263g: an image that still carries EXIF is stripped (BR-16) when attached', async () => {
    const s = await setup();
    const withExif = await realJpeg(true);
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    const up = await s.addUpload({}, withExif);
    await s.admin.update(adminScope, CROP_ID, { imageUploadId: up.id });
    const stored = await s.storage.download(up.storage_key);
    expect((await sharp(stored!).metadata()).exif).toBeUndefined();
  });

  it('BR-263h: the admin list and the farmer crop picker carry the same signed imageUrl, never the key', async () => {
    const s = await setup();
    const up = await s.addUpload();
    s.crops.rows.set(CROP_ID, baseRow({ imageKey: up.storage_key }));

    const adminList = await s.admin.list(adminScope);
    expectSignedUrlFor(adminList.items[0]!.imageUrl, up.storage_key);

    const farmerList = await s.farmer.listCropMaster(farmerScope);
    const item = farmerList.items[0]!;
    expect(cropMasterResponse.safeParse(item).success).toBe(true);
    expectSignedUrlFor(item.imageUrl, up.storage_key);
    expect(item).not.toHaveProperty('imageKey');
  });

  it('BR-263h: Create Listing growable crops carry imageUrl (signed) and nothing else new', async () => {
    const storage = new InMemoryBlobStorage('http://api.test');
    const key = `crop_image/${newId()}.jpg`;
    const repo = {
      listGrowableCrops: async () => [
        { id: CROP_ID, slug: 'carrot', name: 'Carrot', nameTa: null, imageKey: key },
        { id: newId(), slug: 'beans', name: 'Beans', nameTa: null, imageKey: null },
      ],
    };
    const svc = new ListingsService(repo as never, undefined, {} as Executor, undefined, createCropImageSigner(storage));
    const { items } = await svc.listGrowableCrops(aScope({ farmerId: IDS.farmer, roleCode: RoleCode.FARMER, level: ScopeLevel.OWN }));
    // BR-263 item 10 adds the crop category (null here: these fake rows carry none).
    expect(Object.keys(items[0]!).sort()).toEqual(['categoryName', 'categorySlug', 'id', 'imageUrl', 'name', 'nameTa', 'slug']);
    expectSignedUrlFor(items[0]!.imageUrl, key);
    expect(items[1]!.imageUrl).toBeNull();
  });

  it('BR-263i: catalog serializer exposes imageUrl from the allow-list and still leaks no farm field', async () => {
    const storage = new InMemoryBlobStorage('http://api.test');
    const key = `crop_image/${newId()}.webp`;
    const row = {
      crop_id: CROP_ID,
      name: 'Carrot',
      category_id: CATEGORY_ID,
      grade: 'GRADE_1',
      price_per_kg: '60.00',
      available_qty: '10.000',
      unit: 'kg',
      icon_key: 'carrot',
      photo_url: null,
      certification_badges: [],
      warehouse_ids: [IDS.warehouseOoty],
      created_at: new Date(),
      crop_image_key: key,
      farmer_id: IDS.farmer,
      farm_name: 'Green Valley',
      gps: '11.3,76.7',
    } as unknown as RawCatalogProductRow;
    const repo: CatalogRepo = {
      listProducts: async () => ({ items: [row], nextCursor: null, hasMore: false }),
      getProductById: async () => row,
      searchProducts: async () => ({ items: [row], nextCursor: null, hasMore: false }),
      listCategories: async () => [],
      getFeaturedProducts: async () => [row],
    };
    const svc = new CatalogService(repo, undefined, createCropImageSigner(storage));
    for (const res of [
      (await svc.listProducts({ limit: 20, sort: 'NAME_ASC' })).items[0],
      await svc.getProductById(CROP_ID),
      (await svc.searchCatalog({ q: 'car', limit: 20 })).items[0],
      (await svc.getCatalogHome()).featured[0],
    ]) {
      expectSignedUrlFor(res!.imageUrl, key);
      const json = JSON.stringify(res);
      for (const leaked of ['farmer_id', 'farmerId', 'farm_name', 'Green Valley', 'gps', 'crop_image_key', 'imageKey']) {
        expect(json).not.toContain(leaked);
      }
    }
    // No signer given to the bare serializer: the field is present and null.
    expect(serializeProduct(row).imageUrl).toBeNull();
  });
});

describe('BR-263 CROP_IMAGE upload signing (unit)', () => {
  const repo: UploadsRepo = {
    createUpload: async (_db, p) => uploadRow({ storage_key: p.storageKey, mime_type: p.mimeType, uploaded_by: p.uploadedBy ?? null }),
    findByKey: async () => null,
    findById: async () => null,
  };
  const service = createUploadsService(new InMemoryBlobStorage('http://api.test'), repo);

  it('BR-263j: an admin with admin.crop_taxonomy.manage signs a CROP_IMAGE under crop_image/', async () => {
    for (const role of [RoleCode.SUPER_ADMIN, RoleCode.TOHFA_ADMIN]) {
      const target = await service.signUpload(anActor({ roles: [{ code: role }] }), { purpose: 'CROP_IMAGE', contentType: 'image/webp', sizeBytes: 2048 });
      expect(target.storageKey).toMatch(/^crop_image\/[0-9a-f-]{36}\.webp$/);
    }
  });

  it('BR-263j: a farmer, customer or warehouse admin is 403 for CROP_IMAGE (other purposes unchanged)', async () => {
    const others = [
      aFarmer(),
      anActor({ roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer }),
      anActor({ roles: [{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }] }),
      anActor({ roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: IDS.zoneNorth }] }),
    ];
    for (const actor of others) {
      const err = await rejection(service.signUpload(actor, { purpose: 'CROP_IMAGE', contentType: 'image/jpeg', sizeBytes: 2048 }));
      expect(err.status).toBe(403);
      expect(err.code).toBe('FORBIDDEN');
    }
    await expect(service.signUpload(aFarmer(), { purpose: 'LISTING_PHOTO', contentType: 'image/jpeg', sizeBytes: 2048 })).resolves.toHaveProperty('id');
  });

  it('BR-263j: CROP_IMAGE refuses a PDF with 422 on body.contentType', async () => {
    const err = await rejection(service.signUpload(anActor(), { purpose: 'CROP_IMAGE', contentType: 'application/pdf', sizeBytes: 2048 }));
    expect(err.status).toBe(422);
    expect(err.errors).toHaveProperty('body.contentType');
  });
});
