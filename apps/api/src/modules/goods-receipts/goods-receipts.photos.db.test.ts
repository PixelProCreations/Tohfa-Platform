/**
 * BR-314 (real PostgreSQL, rolled back): the GRN photos and the per-item quality-check photos are
 * stored as storage keys on `goods_receipts.photo_keys` / `quality_check_items.photo_keys` and read
 * back as signed URLs, with the real uploads table and the real scoped reads. The attach rules and
 * every refusal are in goods-receipts.photos.test.ts (no database); this file proves the SQL.
 */
import sharp from 'sharp';
import { expect, it } from 'vitest';
import { AppError } from '../../http/problem.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { requireDatabaseTables, insertUser } from '../../test/dbFixtures.js';
import { inGoodsReceiptWorld, type GoodsReceiptWorld } from '../../test/goodsReceiptWorld.js';
import { createCropImageSigner } from '../crops/cropImage.js';
import { uploadsRepo } from '../uploads/uploads.repo.js';
import { goodsReceiptsRepo } from './goods-receipts.repo.js';
import { createGoodsReceiptBody, qcParameters, qualityCheckCreateBody } from './goods-receipts.schema.js';
import { createGoodsReceiptsService } from './goods-receipts.service.js';

const dbReady = (): Promise<boolean> =>
  requireDatabaseTables('uploads', 'goods_receipts', 'quality_checks', 'quality_check_items', 'idempotency_keys');

function dbIt(name: string, fn: (world: GoodsReceiptWorld) => Promise<void>): void {
  it(name, async (ctx) => {
    if (!(await dbReady())) return ctx.skip();
    await inGoodsReceiptWorld(fn);
  });
}

/** The service of the world, but with an in-memory blob storage and the real uploads repo. */
function serviceWithStorage(w: GoodsReceiptWorld) {
  const storage = new InMemoryBlobStorage('http://api.test');
  const service = createGoodsReceiptsService(
    goodsReceiptsRepo,
    async (fn) => fn(w.tx),
    w.tx,
    async () => {},
    undefined,
    { attach: { uploads: uploadsRepo, storage }, sign: createCropImageSigner(storage) },
  );
  async function addUpload(prefix: string, uploadedBy: string): Promise<{ id: string; key: string }> {
    const key = `${prefix}/${crypto.randomUUID()}.jpg`;
    const row = await uploadsRepo.createUpload(w.tx, {
      storageKey: key,
      bucket: 'test',
      mimeType: 'image/jpeg',
      sizeBytes: 100,
      uploadedBy,
    });
    const bytes = await sharp({ create: { width: 8, height: 8, channels: 3, background: { r: 9, g: 99, b: 9 } } }).jpeg().toBuffer();
    await storage.upload(key, bytes, 'image/jpeg');
    return { id: row.id, key };
  }
  return { service, addUpload };
}

dbIt('BR-314j: a receipt created with GRN_PHOTO uploads stores the keys in photo_keys and every read serves signed URLs', async (w) => {
  const { service, addUpload } = serviceWithStorage(w);
  const lot = await w.lot();
  const a = await addUpload('grn_photo', w.adminId);
  const b = await addUpload('grn_photo', w.adminId);

  const created = await service.createGoodsReceipt(
    w.admin,
    w.scope('inventory.goods_receipt.record'),
    createGoodsReceiptBody.parse({
      purchaseOrderId: lot.purchaseOrderId,
      warehouseId: w.ooty,
      grossQtyKg: '20.000',
      photoUploadIds: [a.id, b.id],
    }),
    `br314j-${lot.goodsReceiptId}`,
  );

  const stored = await w.tx.query<{ photo_keys: string[] }>('SELECT photo_keys FROM goods_receipts WHERE id = $1', [created.id]);
  expect(stored.rows[0]?.photo_keys).toEqual([a.key, b.key]);
  expect(created.photos).toHaveLength(2);
  expect(created.photos.every((url) => url.startsWith('http://api.test/storage/'))).toBe(true);

  const read = await service.getById(w.admin, w.scope('inventory.goods_receipt.record'), created.id);
  expect(read.photos).toHaveLength(2);
  expect(JSON.stringify(read)).not.toContain(`"${a.key}"`);
  const page = await service.list(w.admin, w.scope('inventory.goods_receipt.record'), { limit: 100, purchaseOrderId: lot.purchaseOrderId });
  const listed = page.items.find((i) => i.id === created.id);
  expect(listed?.photos).toHaveLength(2);
  expect(JSON.stringify(page)).not.toContain(`"${b.key}"`);
});

dbIt('BR-314j: another user\'s GRN_PHOTO upload is 422 and no receipt row is written', async (w) => {
  const { service, addUpload } = serviceWithStorage(w);
  const lot = await w.lot();
  const other = await insertUser(w.tx, 'ADMIN');
  const foreign = await addUpload('grn_photo', other);

  const before = await w.tx.query<{ n: string }>('SELECT count(*)::text AS n FROM goods_receipts WHERE purchase_order_id = $1', [lot.purchaseOrderId]);
  const err = await service
    .createGoodsReceipt(
      w.admin,
      w.scope('inventory.goods_receipt.record'),
      createGoodsReceiptBody.parse({ purchaseOrderId: lot.purchaseOrderId, warehouseId: w.ooty, grossQtyKg: '20.000', photoUploadIds: [foreign.id] }),
      `br314j-foreign-${lot.goodsReceiptId}`,
    )
    .then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).status).toBe(422);
  const after = await w.tx.query<{ n: string }>('SELECT count(*)::text AS n FROM goods_receipts WHERE purchase_order_id = $1', [lot.purchaseOrderId]);
  expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
});

dbIt('BR-314k: a quality check stores each point\'s QC_ITEM_PHOTO keys in quality_check_items.photo_keys and reads them back as signed URLs', async (w) => {
  const { service, addUpload } = serviceWithStorage(w);
  const lot = await w.lot();
  const a = await addUpload('qc_item_photo', w.adminId);
  const b = await addUpload('qc_item_photo', w.adminId);

  const recorded = await service.recordQualityCheck(
    w.admin,
    w.scope('inventory.quality_check.perform'),
    lot.goodsReceiptId,
    qualityCheckCreateBody.parse({
      assignedGrade: 'GRADE_2',
      outcome: 'PARTIALLY_ACCEPTED',
      acceptedQtyKg: '90.000',
      rejectedQtyKg: '10.000',
      defectNotes: 'Bruised on 10 kg.',
      items: qcParameters.map((parameter, i) => ({
        parameter,
        score: 6,
        passed: true,
        ...(i === 0 ? { photoUploadIds: [a.id] } : i === 3 ? { photoUploadIds: [b.id] } : {}),
      })),
    }),
    `br314k-${lot.goodsReceiptId}`,
  );

  const rows = await w.tx.query<{ parameter: string; photo_keys: string[] }>(
    'SELECT parameter, photo_keys FROM quality_check_items WHERE quality_check_id = $1',
    [recorded.qualityCheck.id],
  );
  const byParameter = new Map(rows.rows.map((r) => [r.parameter, r.photo_keys ?? []]));
  expect(byParameter.get(qcParameters[0]!)).toEqual([a.key]);
  expect(byParameter.get(qcParameters[3]!)).toEqual([b.key]);
  expect(byParameter.get(qcParameters[1]!)).toEqual([]);

  const read = await service.getById(w.admin, w.scope('inventory.goods_receipt.record'), lot.goodsReceiptId);
  const items = read.qualityCheck?.items ?? [];
  expect(items).toHaveLength(5);
  expect(items.find((i) => i.parameter === qcParameters[0])?.photos).toHaveLength(1);
  expect(items.find((i) => i.parameter === qcParameters[1])?.photos).toEqual([]);
  expect(JSON.stringify(read)).not.toContain('photoKeys');
  expect(JSON.stringify(read)).not.toContain(`"${a.key}"`);
});
