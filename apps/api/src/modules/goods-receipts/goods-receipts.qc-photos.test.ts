/**
 * BR-314 (unit): a quality check carries up to five photos, each the inspecting admin's own QC_PHOTO
 * upload, attached by upload id; the storage keys are stored and every response serves them as
 * short-lived signed read URLs. Service-level against fakes (no database): an in-memory blob
 * storage, an uploads lookup and a minimal goods-receipts repo.
 *
 * The attach checks are the shared resolveImageUpload ones (crops/cropImage.ts, BR-263), so a QC
 * photo is held to the same rules as a crop image: own upload, right purpose, image bytes present,
 * EXIF/GPS stripped before anyone is served it.
 */
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { createInMemoryIdempotencyStore } from '../../test/idempotencyStore.js';
import { aFarmer, anActor, aScope, aSubWarehouseAdmin, IDS, newId } from '../../test/factories.js';
import { createCropImageSigner, CROP_IMAGE_READ_URL_TTL_MINUTES } from '../crops/cropImage.js';
import type { UploadRow, UploadsRepo } from '../uploads/uploads.repo.js';
import { createUploadsService } from '../uploads/uploads.service.js';
import type { GoodsReceiptsRepo } from './goods-receipts.repo.js';
import {
  createGoodsReceiptBody,
  qcParameters,
  qualityCheckCreateBody,
  type GoodsReceiptResponse,
  type QualityCheckResponse,
} from './goods-receipts.schema.js';
import { createGoodsReceiptsService } from './goods-receipts.service.js';

const WH = IDS.warehouseOoty;
const GRN_ID = '6b0c1a52-0000-4000-8000-0000000003a1';
const admin = aSubWarehouseAdmin(WH);
const ADMIN = admin.userId;
const OTHER_USER = IDS.userSuperAdmin;

const scope: ResolvedScope = aScope({
  level: ScopeLevel.ALL,
  permission: 'inventory.quality_check.perform',
  roleCode: RoleCode.SUB_WH_ADMIN,
  warehouseIds: [WH],
  userId: ADMIN,
});

const receipt: GoodsReceiptResponse = {
  id: GRN_ID,
  grnNumber: 'GRN-2026-000303',
  purchaseOrderId: '6b0c1a52-0000-4000-8000-0000000003a2',
  warehouseId: WH,
  farmerId: IDS.farmer,
  grossQtyKg: '100.000',
  acceptedQtyKg: '0.000',
  rejectedQtyKg: '0.000',
  rejectionReason: null,
  vehicleNumber: null,
  photos: [],
  status: 'AWAITING_QC',
  receivedBy: ADMIN,
  receivedAt: '2026-12-14T05:00:00.000Z',
  grade: 'GRADE_1',
};

async function realJpeg(withExif = false): Promise<Buffer> {
  const img = sharp({ create: { width: 12, height: 12, channels: 3, background: { r: 20, g: 140, b: 60 } } });
  return (withExif ? img.withMetadata({ exif: { IFD0: { Make: 'DockPhone', ImageDescription: 'GPS 11.41, 76.70' } } }) : img)
    .jpeg()
    .toBuffer();
}

function uploadRow(overrides: Partial<UploadRow> = {}): UploadRow {
  return {
    id: newId(),
    storage_key: `qc_photo/${newId()}.jpg`,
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

/** A raw (unparsed) body: 100 kg received, all rejected, so no batch is stocked (BR-106 is not under test). */
function rawBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    assignedGrade: 'REJECT',
    outcome: 'REJECTED',
    acceptedQtyKg: '0.000',
    rejectedQtyKg: '100.000',
    defectNotes: 'Soft and bruised.',
    items: qcParameters.map((parameter) => ({ parameter, score: 3, passed: false })),
    ...overrides,
  };
}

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
  const inserted: QualityCheckResponse[] = [];
  let stored: QualityCheckResponse | null = null;

  const repo = {
    findGoodsReceiptById: async (_db: Executor, id: string) => (id === GRN_ID ? receipt : null),
    insertQualityCheckWithItems: async (_tx: Executor, data: Record<string, unknown> & { photos: string[] }) => {
      const qc = {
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
        checkedAt: '2026-12-14T05:10:00.000Z',
        items: [],
      } as QualityCheckResponse;
      inserted.push(qc);
      stored = qc;
      return qc;
    },
    findQualityCheckByGoodsReceiptId: async () => stored,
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

  /** Records an upload row and (unless `bytes` is null) puts its bytes in storage. */
  async function addUpload(overrides: Partial<UploadRow> = {}, bytes: Buffer | null | 'jpeg' = 'jpeg'): Promise<UploadRow> {
    const row = uploadRow(overrides);
    uploads.set(row.id, row);
    if (bytes !== null) await storage.upload(row.storage_key, bytes === 'jpeg' ? await realJpeg() : bytes, row.mime_type);
    return row;
  }

  const record = (overrides: Record<string, unknown> = {}, key: string = newId()) =>
    service.recordQualityCheck(admin, scope, GRN_ID, qualityCheckCreateBody.parse(rawBody(overrides)), key);

  return { storage, service, addUpload, record, inserted, lookups: () => uploadLookups };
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

describe('BR-314: quality check photos are the caller\'s own QC_PHOTO uploads, served as signed URLs', () => {
  it('BR-314a: photoUploadIds takes 0-5 upload ids; a sixth, a non-uuid, or anything in photos is refused', () => {
    const ids = (n: number) => Array.from({ length: n }, () => newId());
    expect(qualityCheckCreateBody.safeParse(rawBody({ photoUploadIds: ids(5) })).success).toBe(true);
    const paths = (overrides: Record<string, unknown>) => {
      const parsed = qualityCheckCreateBody.safeParse(rawBody(overrides));
      expect(parsed.success).toBe(false);
      return parsed.success ? [] : parsed.error.issues.map((i) => i.path.join('.'));
    };
    expect(paths({ photoUploadIds: ids(6) })).toContain('photoUploadIds');
    expect(paths({ photoUploadIds: ['qc_photo/abc.jpg'] })).toContain('photoUploadIds.0');
    // A caller-chosen string would be stored and then signed for reading: never accepted again.
    expect(paths({ photos: ['farmer_document/someone-else.pdf'] })).toContain('photos');
    // Without photos the parsed body is what it was before, so an existing Idempotency-Key still binds.
    const plain = qualityCheckCreateBody.parse(rawBody());
    expect(plain).not.toHaveProperty('photoUploadIds');
    expect(plain.photos).toEqual([]);
  });

  it('BR-314b: own QC_PHOTO uploads are stored as storage keys, in order, and answered as signed URLs', async () => {
    const s = setup();
    const first = await s.addUpload();
    const second = await s.addUpload({ mime_type: 'image/png', storage_key: `qc_photo/${newId()}.png` }, await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 1, g: 2, b: 3 } } }).png().toBuffer());

    const result = await s.record({ photoUploadIds: [first.id, second.id] });

    expect(s.inserted).toHaveLength(1);
    expect(s.inserted[0]!.photos).toEqual([first.storage_key, second.storage_key]);
    expect(result.qualityCheck.photos).toHaveLength(2);
    expectSignedUrlFor(result.qualityCheck.photos[0], first.storage_key);
    expectSignedUrlFor(result.qualityCheck.photos[1], second.storage_key);
    // The key itself never leaves the API as a value of its own.
    expect(result.qualityCheck.photos).not.toContain(first.storage_key);
  });

  it('BR-314c: another user\'s upload, another purpose, a missing file or a repeated id is 422 on body.photoUploadIds and nothing is written', async () => {
    const s = setup();
    const foreign = await s.addUpload({ uploaded_by: OTHER_USER });
    const cropImage = await s.addUpload({ storage_key: `crop_image/${newId()}.jpg` });
    const notUploaded = await s.addUpload({}, null);
    const own = await s.addUpload();

    for (const photoUploadIds of [[foreign.id], [cropImage.id], [notUploaded.id], [newId()], [own.id, own.id]]) {
      const err = await rejection(s.record({ photoUploadIds }));
      expect(err.code).toBe('VALIDATION_FAILED');
      expect(err.status).toBe(422);
      expect(err.errors).toHaveProperty(['body.photoUploadIds']);
    }
    expect(s.inserted).toHaveLength(0);
  });

  it('BR-314d: a photo that still carries EXIF/GPS is stripped in storage before it is attached', async () => {
    const s = setup();
    const up = await s.addUpload({}, await realJpeg(true));
    expect((await sharp((await s.storage.download(up.storage_key))!).metadata()).exif).toBeDefined();

    await s.record({ photoUploadIds: [up.id] });

    const meta = await sharp((await s.storage.download(up.storage_key))!).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.format).toBe('jpeg');
  });

  it('BR-314e: a replayed Idempotency-Key answers fresh signed URLs and does not attach the photos again', async () => {
    const s = setup();
    const up = await s.addUpload();
    const key = newId();

    const first = await s.record({ photoUploadIds: [up.id] }, key);
    const lookupsAfterFirst = s.lookups();
    const replay = await s.record({ photoUploadIds: [up.id] }, key);

    expect(s.inserted).toHaveLength(1);
    expect(s.lookups()).toBe(lookupsAfterFirst);
    expect(replay.qualityCheck.id).toBe(first.qualityCheck.id);
    // The stored answer holds the key; the replay signs it again rather than returning it raw.
    expectSignedUrlFor(replay.qualityCheck.photos[0], up.storage_key);
  });

  it('BR-314f: the receipt read serves the stored photos as signed URLs, never the keys', async () => {
    const s = setup();
    const up = await s.addUpload();
    await s.record({ photoUploadIds: [up.id] });

    const detail = await s.service.getById(admin, scope, GRN_ID);

    expect(detail.qualityCheck?.photos).toHaveLength(1);
    expectSignedUrlFor(detail.qualityCheck?.photos[0], up.storage_key);
    expect(JSON.stringify(detail)).not.toContain(`"${up.storage_key}"`);
  });
});

describe('BR-314g: who may sign a QC_PHOTO upload', () => {
  const repo: UploadsRepo = {
    createUpload: async (_db, p) => uploadRow({ storage_key: p.storageKey, mime_type: p.mimeType, uploaded_by: p.uploadedBy ?? null }),
    findByKey: async () => null,
    findById: async () => null,
  };
  const service = createUploadsService(new InMemoryBlobStorage('http://api.test'), repo);

  it('BR-314g: a Main or Sub warehouse admin (inventory.quality_check.perform) signs a private QC_PHOTO under qc_photo/', async () => {
    for (const actor of [aSubWarehouseAdmin(WH), anActor({ roles: [{ code: RoleCode.MAIN_WH_ADMIN }] })]) {
      const target = await service.signUpload(actor, { purpose: 'QC_PHOTO', contentType: 'image/jpeg', sizeBytes: 2048 });
      expect(target.storageKey).toMatch(/^qc_photo\/[0-9a-f-]{36}\.jpg$/);
    }
  });

  it('BR-314g: a farmer or customer is 403 for QC_PHOTO, and a PDF is refused with 422', async () => {
    for (const actor of [aFarmer(), anActor({ roles: [{ code: RoleCode.CUSTOMER }], customerId: IDS.customer })]) {
      const err = await rejection(service.signUpload(actor, { purpose: 'QC_PHOTO', contentType: 'image/jpeg', sizeBytes: 2048 }));
      expect(err.status).toBe(403);
      expect(err.code).toBe('FORBIDDEN');
    }
    const pdf = await rejection(service.signUpload(aSubWarehouseAdmin(WH), { purpose: 'QC_PHOTO', contentType: 'application/pdf', sizeBytes: 2048 }));
    expect(pdf.status).toBe(422);
  });
});

// BR-314h is the LEGACY side: the free-string fields stay refused (only the empty list parses), now that the
// proper way in exists (photoUploadIds, goods-receipts.photos.test.ts BR-314i..BR-314m).
describe('BR-314h: the two other photo fields never take a caller-chosen storage key', () => {
  it('BR-314h: a per-item photoKeys entry on a quality check is still refused (422 on items.N.photoKeys); an empty array still parses', () => {
    const items = qcParameters.map((parameter, i) => ({ parameter, score: 3, passed: false, ...(i === 0 ? { photoKeys: ['farmer_document/someone-else.pdf'] } : {}) }));
    const bad = qualityCheckCreateBody.safeParse(rawBody({ items }));
    expect(bad.success).toBe(false);
    expect(bad.success ? [] : bad.error.issues.map((i) => i.path.join('.'))).toContain('items.0.photoKeys');
    const ok = qualityCheckCreateBody.safeParse(rawBody({ items: qcParameters.map((parameter) => ({ parameter, score: 3, passed: false, photoKeys: [] })) }));
    expect(ok.success).toBe(true);
    // Absent stays absent-equivalent: defaults to [] so an old body keeps its Idempotency-Key binding.
    expect(qualityCheckCreateBody.parse(rawBody()).items[0]!.photoKeys).toEqual([]);
  });

  it('BR-314h: GoodsReceiptCreate.photos with any string is refused (422 on photos); an empty or absent list still parses', () => {
    const base = { purchaseOrderId: newId(), warehouseId: newId(), grossQtyKg: '10.000' };
    const bad = createGoodsReceiptBody.safeParse({ ...base, photos: ['qc_photo/not-mine.jpg'] });
    expect(bad.success).toBe(false);
    expect(bad.success ? [] : bad.error.issues.map((i) => i.path.join('.'))).toContain('photos');
    expect(createGoodsReceiptBody.safeParse({ ...base, photos: [] }).success).toBe(true);
    expect(createGoodsReceiptBody.parse(base).photos).toEqual([]);
  });
});
