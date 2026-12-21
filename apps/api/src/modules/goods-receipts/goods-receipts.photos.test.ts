/**
 * BR-314 (unit): the goods-receipt (GRN) photos and the per-item quality-check photos are attached the
 * SAME way as a quality check's own photos: by the id of the caller's own upload of the right
 * purpose (GRN_PHOTO for the receipt, QC_ITEM_PHOTO for one check point), through the shared
 * `resolveImageUpload` (own upload, purpose from the key prefix, image bytes in storage, EXIF/GPS
 * stripped), stored as storage keys and answered only as short-lived signed read URLs.
 *
 * Service-level against fakes (no database): an in-memory blob storage, an uploads lookup and a
 * minimal goods-receipts repo.
 */
import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import { aFarmer, anActor, aScope, aSubWarehouseAdmin, IDS, newId } from '../../test/factories.js';
import * as cropImage from '../crops/cropImage.js';
import { createCropImageSigner, CROP_IMAGE_READ_URL_TTL_MINUTES } from '../crops/cropImage.js';
import type { UploadRow, UploadsRepo } from '../uploads/uploads.repo.js';
import { PURPOSE_SIGN_PERMISSION, UploadPurpose } from '../uploads/uploads.schema.js';
import { createUploadsService } from '../uploads/uploads.service.js';
import type { GoodsReceiptRow, GoodsReceiptsRepo } from './goods-receipts.repo.js';
import {
  createGoodsReceiptBody,
  GRN_PHOTOS_MAX,
  QC_ITEM_PHOTOS_MAX,
  QC_PHOTOS_MAX,
  qcParameters,
  qualityCheckCreateBody,
} from './goods-receipts.schema.js';
import { createGoodsReceiptsService } from './goods-receipts.service.js';

// The SAME shared resolver must be used (not a copy of it): wrap it with a spy that still runs it.
vi.mock('../crops/cropImage.js', async (importOriginal) => {
  const actual = await importOriginal<typeof cropImage>();
  return { ...actual, resolveImageUpload: vi.fn(actual.resolveImageUpload) };
});

const WH = IDS.warehouseOoty;
const OTHER_WH = IDS.warehouseCoonoor;
const PO_ID = '7c0d2b63-0000-4000-8000-000000000314';
const GRN_ID = '6b0c1a52-0000-4000-8000-0000000003b1';
const admin = aSubWarehouseAdmin(WH);
const ADMIN = admin.userId;
const OTHER_USER = IDS.userSuperAdmin;

const scope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'inventory.goods_receipt.record',
  roleCode: RoleCode.SUB_WH_ADMIN,
  warehouseIds: [WH],
  userId: ADMIN,
});

async function realJpeg(withExif = false): Promise<Buffer> {
  const img = sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 20, g: 140, b: 60 } } });
  return (withExif ? img.withMetadata({ exif: { IFD0: { Make: 'DockPhone', ImageDescription: 'GPS 11.41, 76.70' } } }) : img)
    .jpeg()
    .toBuffer();
}

function uploadRow(purposePrefix: string, overrides: Partial<UploadRow> = {}): UploadRow {
  return {
    id: newId(),
    storage_key: `${purposePrefix}/${newId()}.jpg`,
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

function receiptRow(photoKeys: string[]): GoodsReceiptRow {
  return {
    id: GRN_ID,
    grn_number: 'GRN-2026-000314',
    purchase_order_id: PO_ID,
    warehouse_id: WH,
    farmer_id: IDS.farmer,
    status: 'AWAITING_QC',
    gross_qty_kg: '100.000',
    accepted_qty_kg: '0.000',
    rejected_qty_kg: '0.000',
    rejection_reason: null,
    vehicle_number: null,
    photo_keys: photoKeys,
    received_by: ADMIN,
    received_at: new Date('2026-12-21T05:00:00.000Z'),
    created_at: new Date('2026-12-21T05:00:00.000Z'),
    updated_at: null,
    shortfall_qty_kg: null,
    shortfall_reason: null,
    shortfall_note: null,
  };
}

type StoredCheckInput = { photos: string[]; items: Array<{ parameter: string; photoKeys: string[] }> };

function setup() {
  const storage = new InMemoryBlobStorage('http://api.test');
  const uploads = new Map<string, UploadRow>();
  let uploadLookups = 0;
  const uploadsFake: Pick<UploadsRepo, 'findById'> = {
    findById: async (_db, id) => {
      uploadLookups += 1;
      return uploads.get(id) ?? null;
    },
  };

  const receipts: GoodsReceiptRow[] = [];
  const checks: StoredCheckInput[] = [];
  let storedCheck: Record<string, unknown> | null = null;

  const repo = {
    findPurchaseOrderForReceipt: async (_tx: Executor, id: string, s: ResolvedScope) =>
      id === PO_ID && (s.warehouseIds.length === 0 || s.warehouseIds.includes(WH))
        ? {
            id: PO_ID,
            poNumber: 'PO-2026-000314',
            farmerId: IDS.farmer,
            warehouseId: WH,
            cropId: newId(),
            cropName: 'Carrot',
            grade: 'GRADE_1',
            quantityKg: '100.000',
            pricePerKg: '40.00',
            status: 'ISSUED',
          }
        : null,
    findReceiptIntake: async () => ({ status: 'ISSUED', quantityKg: '100.000', priorGrossQtyKg: '0.000', shortClosed: false }),
    setPurchaseOrderStatus: async () => {},
    insertGoodsReceipt: async (_tx: Executor, data: { photos: string[] }) => {
      const row = receiptRow(data.photos);
      receipts.push(row);
      return row;
    },
    findFarmerUserId: async () => null,
    findGoodsReceiptById: async (_db: Executor, id: string, s: ResolvedScope) =>
      id === GRN_ID && (s.warehouseIds.length === 0 || s.warehouseIds.includes(WH))
        ? {
            id: GRN_ID,
            grnNumber: 'GRN-2026-000314',
            purchaseOrderId: PO_ID,
            warehouseId: WH,
            farmerId: IDS.farmer,
            grossQtyKg: '100.000',
            acceptedQtyKg: '0.000',
            rejectedQtyKg: '0.000',
            rejectionReason: null,
            vehicleNumber: null,
            photos: receipts[0]?.photo_keys ?? [],
            status: 'AWAITING_QC',
            receivedBy: ADMIN,
            receivedAt: '2026-12-21T05:00:00.000Z',
            grade: 'GRADE_1',
          }
        : null,
    listGoodsReceipts: async () => ({
      items: receipts.map((r) => ({ id: r.id, photos: r.photo_keys })),
      nextCursor: null,
      hasMore: false,
    }),
    insertQualityCheckWithItems: async (_tx: Executor, data: StoredCheckInput) => {
      checks.push(data);
      storedCheck = {
        id: newId(),
        goodsReceiptId: GRN_ID,
        warehouseId: WH,
        assignedGrade: 'REJECT',
        listedGrade: 'GRADE_1',
        outcome: 'REJECTED',
        acceptedQtyKg: '0.000',
        rejectedQtyKg: '100.000',
        priceAdjustment: '0.00',
        defectNotes: 'Soft and bruised.',
        photos: data.photos,
        checkedBy: ADMIN,
        checkedAt: '2026-12-21T05:10:00.000Z',
        items: data.items.map((it, idx) => ({
          id: `00000000-0000-4000-8000-00000000000${idx}`,
          qualityCheckId: GRN_ID,
          parameter: it.parameter,
          passed: false,
          photoKeys: it.photoKeys,
        })),
      };
      return storedCheck;
    },
    findQualityCheckByGoodsReceiptId: async () => storedCheck,
    updateGoodsReceiptStatus: async () => {},
    recordAudit: async () => 'audit-1',
  } as unknown as GoodsReceiptsRepo;

  const tx = { query: async () => ({ rows: [] }) } as unknown as Executor;
  const service = createGoodsReceiptsService(
    repo,
    async (fn) => fn(tx),
    tx,
    async () => {},
    createInMemoryIdempotencyStore(),
    { attach: { uploads: uploadsFake, storage }, sign: createCropImageSigner(storage) },
  );

  async function addUpload(
    purposePrefix: string,
    overrides: Partial<UploadRow> = {},
    bytes: Buffer | null | 'jpeg' = 'jpeg',
  ): Promise<UploadRow> {
    const row = uploadRow(purposePrefix, overrides);
    uploads.set(row.id, row);
    if (bytes !== null) await storage.upload(row.storage_key, bytes === 'jpeg' ? await realJpeg() : bytes, row.mime_type);
    return row;
  }

  const receive = (overrides: Record<string, unknown> = {}, key: string = newId()) =>
    service.createGoodsReceipt(
      admin,
      scope,
      createGoodsReceiptBody.parse({ purchaseOrderId: PO_ID, warehouseId: WH, grossQtyKg: '100.000', ...overrides }),
      key,
    );

  const checkBody = (itemOverrides: Array<Record<string, unknown>> = [], overrides: Record<string, unknown> = {}) => ({
    assignedGrade: 'REJECT',
    outcome: 'REJECTED',
    acceptedQtyKg: '0.000',
    rejectedQtyKg: '100.000',
    defectNotes: 'Soft and bruised.',
    items: qcParameters.map((parameter, i) => ({ parameter, score: 3, passed: false, ...(itemOverrides[i] ?? {}) })),
    ...overrides,
  });

  const check = (itemOverrides: Array<Record<string, unknown>> = [], overrides: Record<string, unknown> = {}, key: string = newId()) =>
    service.recordQualityCheck(admin, scope, GRN_ID, qualityCheckCreateBody.parse(checkBody(itemOverrides, overrides)), key);

  return { storage, service, addUpload, receive, check, checkBody, receipts, checks, lookups: () => uploadLookups };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  const outcome = await promise.then(
    () => new Error('expected a rejection'),
    (e: unknown) => e,
  );
  if (!(outcome instanceof AppError)) throw outcome;
  return outcome;
}

function expectSignedUrlFor(url: string | undefined, key: string): void {
  expect(url).toEqual(expect.any(String));
  const parsed = new URL(url!);
  expect(parsed.pathname).toBe(`/storage/${key}`);
  expect(parsed.searchParams.get('sig')).toMatch(/^[0-9a-f]{16,}$/);
  const ttlMs = Date.parse(parsed.searchParams.get('expires') ?? '') - Date.now();
  expect(ttlMs).toBeGreaterThan(0);
  expect(ttlMs).toBeLessThanOrEqual(CROP_IMAGE_READ_URL_TTL_MINUTES * 60_000 + 1000);
}

const ids = (n: number) => Array.from({ length: n }, () => newId());
const issuePaths = (parsed: { success: boolean; error?: { issues: Array<{ path: Array<string | number> }> } }) =>
  parsed.success ? [] : (parsed.error?.issues ?? []).map((i) => i.path.join('.'));

describe('BR-314i: the request shapes of the two new photo fields', () => {
  it('BR-314i: both caps are the one quality-check photo limit, not a new number', () => {
    expect(GRN_PHOTOS_MAX).toBe(QC_PHOTOS_MAX);
    expect(QC_ITEM_PHOTOS_MAX).toBe(QC_PHOTOS_MAX);
  });

  it('BR-314i: GoodsReceiptCreate.photoUploadIds takes 0-max upload ids; one more, a non-uuid, or any string in photos is refused', () => {
    const base = { purchaseOrderId: newId(), warehouseId: newId(), grossQtyKg: '10.000' };
    expect(createGoodsReceiptBody.safeParse({ ...base, photoUploadIds: ids(GRN_PHOTOS_MAX) }).success).toBe(true);
    expect(issuePaths(createGoodsReceiptBody.safeParse({ ...base, photoUploadIds: ids(GRN_PHOTOS_MAX + 1) }))).toContain('photoUploadIds');
    expect(issuePaths(createGoodsReceiptBody.safeParse({ ...base, photoUploadIds: ['grn_photo/abc.jpg'] }))).toContain('photoUploadIds.0');
    // Legacy: a caller-chosen key is still refused; an empty list still parses.
    expect(issuePaths(createGoodsReceiptBody.safeParse({ ...base, photos: ['qc_photo/not-mine.jpg'] }))).toContain('photos');
    expect(createGoodsReceiptBody.safeParse({ ...base, photos: [] }).success).toBe(true);
    // Absent stays absent so an old body keeps its Idempotency-Key binding (BR-118).
    const plain = createGoodsReceiptBody.parse(base);
    expect(plain).not.toHaveProperty('photoUploadIds');
    expect(plain.photos).toEqual([]);
  });

  it('BR-314i: QualityCheckItemCreate.photoUploadIds takes 0-max ids; one more, a non-uuid, or any string in photoKeys is refused', () => {
    const body = (item: Record<string, unknown>) =>
      qualityCheckCreateBody.safeParse({
        assignedGrade: 'REJECT',
        outcome: 'REJECTED',
        acceptedQtyKg: '0.000',
        rejectedQtyKg: '100.000',
        defectNotes: 'x',
        items: qcParameters.map((parameter, i) => ({ parameter, score: 3, passed: false, ...(i === 0 ? item : {}) })),
      });
    expect(body({ photoUploadIds: ids(QC_ITEM_PHOTOS_MAX) }).success).toBe(true);
    expect(issuePaths(body({ photoUploadIds: ids(QC_ITEM_PHOTOS_MAX + 1) }))).toContain('items.0.photoUploadIds');
    expect(issuePaths(body({ photoUploadIds: ['qc_item_photo/abc.jpg'] }))).toContain('items.0.photoUploadIds.0');
    expect(issuePaths(body({ photoKeys: ['farmer_document/someone-else.pdf'] }))).toContain('items.0.photoKeys');
    expect(body({ photoKeys: [] }).success).toBe(true);
  });
});

describe('BR-314j: a goods receipt carries up to the cap of the caller\'s own GRN_PHOTO uploads, served as signed URLs', () => {
  it('BR-314j: own GRN_PHOTO uploads are stored as storage keys, in order, and answered as signed URLs', async () => {
    const s = setup();
    const first = await s.addUpload('grn_photo');
    const second = await s.addUpload('grn_photo');

    const res = await s.receive({ photoUploadIds: [first.id, second.id] });

    expect(s.receipts).toHaveLength(1);
    expect(s.receipts[0]!.photo_keys).toEqual([first.storage_key, second.storage_key]);
    expect(res.photos).toHaveLength(2);
    expectSignedUrlFor(res.photos[0], first.storage_key);
    expectSignedUrlFor(res.photos[1], second.storage_key);
    expect(res.photos).not.toContain(first.storage_key);
    expect(JSON.stringify(res)).not.toContain(`"${second.storage_key}"`);
  });

  it('BR-314j: a receipt without photos is answered with none and reads no upload', async () => {
    const s = setup();
    const res = await s.receive();
    expect(res.photos).toEqual([]);
    expect(s.lookups()).toBe(0);
  });

  it('BR-314j: another user\'s upload, another purpose, a missing file, an unknown id or a repeated id is 422 on body.photoUploadIds and nothing is written', async () => {
    const s = setup();
    const foreign = await s.addUpload('grn_photo', { uploaded_by: OTHER_USER });
    const qcPhoto = await s.addUpload('qc_photo');
    const itemPhoto = await s.addUpload('qc_item_photo');
    const notUploaded = await s.addUpload('grn_photo', {}, null);
    const pdf = await s.addUpload('grn_photo', { mime_type: 'application/pdf', storage_key: `grn_photo/${newId()}.pdf` });
    const own = await s.addUpload('grn_photo');

    for (const photoUploadIds of [[foreign.id], [qcPhoto.id], [itemPhoto.id], [notUploaded.id], [pdf.id], [newId()], [own.id, own.id]]) {
      const err = await rejection(s.receive({ photoUploadIds }));
      expect(err.code).toBe('VALIDATION_FAILED');
      expect(err.status).toBe(422);
      expect(err.errors).toHaveProperty(['body.photoUploadIds']);
    }
    expect(s.receipts).toHaveLength(0);
  });

  it('BR-314j: a photo that still carries EXIF/GPS is stripped in storage before it is attached', async () => {
    const s = setup();
    const up = await s.addUpload('grn_photo', {}, await realJpeg(true));
    expect((await sharp((await s.storage.download(up.storage_key))!).metadata()).exif).toBeDefined();

    await s.receive({ photoUploadIds: [up.id] });

    const meta = await sharp((await s.storage.download(up.storage_key))!).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.format).toBe('jpeg');
  });

  it('BR-314j: a replayed Idempotency-Key answers fresh signed URLs and attaches nothing again', async () => {
    const s = setup();
    const up = await s.addUpload('grn_photo');
    const key = newId();

    const first = await s.receive({ photoUploadIds: [up.id] }, key);
    const lookupsAfterFirst = s.lookups();
    const replay = await s.receive({ photoUploadIds: [up.id] }, key);

    expect(s.receipts).toHaveLength(1);
    expect(s.lookups()).toBe(lookupsAfterFirst);
    expect(replay.id).toBe(first.id);
    expectSignedUrlFor(replay.photos[0], up.storage_key);
  });

  it('BR-314j: another warehouse is the same 404 as an unknown one, raised before any upload is read', async () => {
    const s = setup();
    const up = await s.addUpload('grn_photo');
    const err = await rejection(
      s.service.createGoodsReceipt(
        admin,
        scope,
        createGoodsReceiptBody.parse({ purchaseOrderId: PO_ID, warehouseId: OTHER_WH, grossQtyKg: '100.000', photoUploadIds: [up.id] }),
        newId(),
      ),
    );
    expect(err.status).toBe(404);
    expect(s.lookups()).toBe(0);
    expect(s.receipts).toHaveLength(0);
  });

  it('BR-314j: the receipt read and the list serve the stored photos as signed URLs, never the keys', async () => {
    const s = setup();
    const up = await s.addUpload('grn_photo');
    await s.receive({ photoUploadIds: [up.id] });

    const detail = await s.service.getById(admin, scope, GRN_ID);
    expectSignedUrlFor(detail.photos[0], up.storage_key);
    expect(JSON.stringify(detail)).not.toContain(`"${up.storage_key}"`);

    const list = await s.service.list(admin, scope, { limit: 20 } as never);
    expectSignedUrlFor(list.items[0]!.photos[0], up.storage_key);
    expect(JSON.stringify(list)).not.toContain(`"${up.storage_key}"`);
  });

  it('BR-314j: a receipt of another warehouse is a 404 on read and absent from a list, so its photos are never signed', async () => {
    const s = setup();
    const up = await s.addUpload('grn_photo');
    await s.receive({ photoUploadIds: [up.id] });
    const outsider = aScope({
      level: ScopeLevel.ALL,
      permission: 'inventory.goods_receipt.read',
      roleCode: RoleCode.SUB_WH_ADMIN,
      warehouseIds: [OTHER_WH],
      userId: ADMIN,
    });
    const err = await rejection(s.service.getById(admin, outsider, GRN_ID));
    expect(err.status).toBe(404);
    const list = await s.service.list(admin, outsider, { limit: 20, warehouseId: WH } as never);
    expect(list.items).toEqual([]);
  });
});

describe('BR-314k: a quality-check point carries up to the cap of the caller\'s own QC_ITEM_PHOTO uploads, served as signed URLs', () => {
  it('BR-314k: own QC_ITEM_PHOTO uploads are stored per item as keys and answered as items[].photos signed URLs', async () => {
    const s = setup();
    const a = await s.addUpload('qc_item_photo');
    const b = await s.addUpload('qc_item_photo');
    const c = await s.addUpload('qc_item_photo');

    const result = await s.check([{ photoUploadIds: [a.id, b.id] }, {}, { photoUploadIds: [c.id] }]);

    expect(s.checks).toHaveLength(1);
    expect(s.checks[0]!.items[0]!.photoKeys).toEqual([a.storage_key, b.storage_key]);
    expect(s.checks[0]!.items[1]!.photoKeys).toEqual([]);
    expect(s.checks[0]!.items[2]!.photoKeys).toEqual([c.storage_key]);
    const items = result.qualityCheck.items!;
    expectSignedUrlFor(items[0]!.photos[0], a.storage_key);
    expectSignedUrlFor(items[0]!.photos[1], b.storage_key);
    expect(items[1]!.photos).toEqual([]);
    expectSignedUrlFor(items[2]!.photos[0], c.storage_key);
    // The stored keys never leave the API: not as `photoKeys`, not as a value.
    expect(JSON.stringify(result)).not.toContain('photoKeys');
    expect(JSON.stringify(result)).not.toContain(`"${a.storage_key}"`);
  });

  it('BR-314k: another user\'s upload, another purpose (QC_PHOTO, GRN_PHOTO), a missing file, an unknown id, or an id repeated within or across items is 422 on body.items.N.photoUploadIds and nothing is written', async () => {
    const s = setup();
    const foreign = await s.addUpload('qc_item_photo', { uploaded_by: OTHER_USER });
    const checkPhoto = await s.addUpload('qc_photo');
    const grnPhoto = await s.addUpload('grn_photo');
    const notUploaded = await s.addUpload('qc_item_photo', {}, null);
    const own = await s.addUpload('qc_item_photo');

    const cases: Array<[Array<Record<string, unknown>>, string]> = [
      [[{}, { photoUploadIds: [foreign.id] }], 'body.items.1.photoUploadIds'],
      [[{ photoUploadIds: [checkPhoto.id] }], 'body.items.0.photoUploadIds'],
      [[{}, {}, { photoUploadIds: [grnPhoto.id] }], 'body.items.2.photoUploadIds'],
      [[{ photoUploadIds: [notUploaded.id] }], 'body.items.0.photoUploadIds'],
      [[{}, {}, {}, { photoUploadIds: [newId()] }], 'body.items.3.photoUploadIds'],
      [[{ photoUploadIds: [own.id, own.id] }], 'body.items.0.photoUploadIds'],
      [[{ photoUploadIds: [own.id] }, { photoUploadIds: [own.id] }], 'body.items.1.photoUploadIds'],
    ];
    for (const [items, field] of cases) {
      const err = await rejection(s.check(items));
      expect(err.code).toBe('VALIDATION_FAILED');
      expect(err.status).toBe(422);
      expect(err.errors).toHaveProperty([field]);
    }
    expect(s.checks).toHaveLength(0);
  });

  it('BR-314k: a point photo that still carries EXIF/GPS is stripped in storage before it is attached', async () => {
    const s = setup();
    const up = await s.addUpload('qc_item_photo', {}, await realJpeg(true));
    await s.check([{ photoUploadIds: [up.id] }]);
    const meta = await sharp((await s.storage.download(up.storage_key))!).metadata();
    expect(meta.exif).toBeUndefined();
  });

  it('BR-314k: the receipt read serves each point\'s photos as signed URLs, never the keys', async () => {
    const s = setup();
    const up = await s.addUpload('qc_item_photo');
    await s.check([{}, { photoUploadIds: [up.id] }]);

    const detail = await s.service.getById(admin, scope, GRN_ID);

    expectSignedUrlFor(detail.qualityCheck?.items?.[1]?.photos[0], up.storage_key);
    expect(JSON.stringify(detail)).not.toContain(`"${up.storage_key}"`);
    expect(JSON.stringify(detail)).not.toContain('photoKeys');
  });

  it('BR-314k: a replayed Idempotency-Key answers fresh signed URLs for the points and attaches nothing again', async () => {
    const s = setup();
    const up = await s.addUpload('qc_item_photo');
    const key = newId();
    const first = await s.check([{ photoUploadIds: [up.id] }], {}, key);
    const lookupsAfterFirst = s.lookups();
    const replay = await s.check([{ photoUploadIds: [up.id] }], {}, key);
    expect(s.checks).toHaveLength(1);
    expect(s.lookups()).toBe(lookupsAfterFirst);
    expect(replay.qualityCheck.id).toBe(first.qualityCheck.id);
    expectSignedUrlFor(replay.qualityCheck.items?.[0]?.photos[0], up.storage_key);
  });
});

describe('BR-314l: both attach flows reuse the one shared, EXIF-stripping resolver', () => {
  it('BR-314l: GRN photos go through resolveImageUpload with GRN_PHOTO and point photos with QC_ITEM_PHOTO', async () => {
    const resolver = vi.mocked(cropImage.resolveImageUpload);
    resolver.mockClear();
    const s = setup();
    const grn = await s.addUpload('grn_photo');
    const point = await s.addUpload('qc_item_photo');

    await s.receive({ photoUploadIds: [grn.id] });
    await s.check([{ photoUploadIds: [point.id] }]);

    const targets = resolver.mock.calls.map((call) => call[4]);
    expect(targets).toContainEqual({ purpose: UploadPurpose.GRN_PHOTO, field: 'photoUploadIds' });
    expect(targets).toContainEqual({ purpose: UploadPurpose.QC_ITEM_PHOTO, field: 'items.0.photoUploadIds' });
  });
});

describe('BR-314m: who may sign a GRN_PHOTO or QC_ITEM_PHOTO upload', () => {
  const repo: UploadsRepo = {
    createUpload: async (_db, p) => uploadRow('x', { storage_key: p.storageKey, mime_type: p.mimeType, uploaded_by: p.uploadedBy ?? null }),
    findByKey: async () => null,
    findById: async () => null,
  };
  const service = createUploadsService(new InMemoryBlobStorage('http://api.test'), repo);

  it('BR-314m: each purpose is gated by the permission that records what it becomes', () => {
    expect(PURPOSE_SIGN_PERMISSION[UploadPurpose.GRN_PHOTO]).toBe('inventory.goods_receipt.record');
    expect(PURPOSE_SIGN_PERMISSION[UploadPurpose.QC_ITEM_PHOTO]).toBe('inventory.quality_check.perform');
  });

  it('BR-314m: a Main or Sub warehouse admin signs a private image under grn_photo/ and qc_item_photo/', async () => {
    for (const actor of [aSubWarehouseAdmin(WH), anActor({ roles: [{ code: RoleCode.MAIN_WH_ADMIN }] })]) {
      const grn = await service.signUpload(actor, { purpose: 'GRN_PHOTO', contentType: 'image/jpeg', sizeBytes: 2048 });
      expect(grn.storageKey).toMatch(/^grn_photo\/[0-9a-f-]{36}\.jpg$/);
      const item = await service.signUpload(actor, { purpose: 'QC_ITEM_PHOTO', contentType: 'image/png', sizeBytes: 2048 });
      expect(item.storageKey).toMatch(/^qc_item_photo\/[0-9a-f-]{36}\.png$/);
    }
  });

  it('BR-314m: a farmer or customer is 403 for both, and a PDF is refused with 422', async () => {
    for (const purpose of ['GRN_PHOTO', 'QC_ITEM_PHOTO'] as const) {
      for (const actor of [aFarmer(), anActor({ roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer })]) {
        const err = await rejection(service.signUpload(actor, { purpose, contentType: 'image/jpeg', sizeBytes: 2048 }));
        expect(err.status).toBe(403);
        expect(err.code).toBe('FORBIDDEN');
      }
      const pdf = await rejection(service.signUpload(aSubWarehouseAdmin(WH), { purpose, contentType: 'application/pdf', sizeBytes: 2048 }));
      expect(pdf.status).toBe(422);
    }
  });
});
