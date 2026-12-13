/**
 * Crop-image seed: gives each reference crop that has a supplied picture (cropImages.data.ts, 28
 * of the 30) its BR-263 image. `pnpm --filter @tohfa/api seed:crop-images` (cli.ts) and
 * cropImagesSeed.db.test.ts both call runCropImagesSeed.
 *
 * FILL ONLY IF EMPTY. A crop whose image_key is already set (an admin's upload, or this seed's
 * from an earlier run) is skipped untouched, so a re-run is a no-op and an admin's choice always
 * survives. No other crop_master column is written.
 *
 * WHAT IS STORED is exactly what the admin crop form's upload flow leaves behind (BR-263):
 *   - the bytes in blob storage under `crop_image/<uuid>.png` (storageKeyPrefixFor(CROP_IMAGE), the
 *     key scheme uploads.service.ts signs), through the same BlobStorage the API serves from;
 *   - an `uploads` row for that key (image/png, its size, is_public false like every CROP_IMAGE).
 *     There is no user behind a seed, so the row is tied to the crop instead of a user
 *     (uploaded_by NULL, entity_type 'crop_master', entity_id the crop): the "owned by a row, not
 *     a user" case uploads.service.ts documents for pre-account uploads;
 *   - crop_master.image_key = that key, through cropsRepo.updateCropMaster (the admin PATCH's write).
 * The assets are checked up front (real, decodable PNG, no EXIF/XMP/IPTC: BR-16) and stored
 * byte-for-byte, so nothing needs stripping later.
 *
 * The database side is one transaction, with one audit_log row per crop changed (actor SYSTEM,
 * `crop_taxonomy.crop_master.seed_image`) in that same transaction. Storage is not
 * transactional: if the run fails after some files were written, the transaction rolls back and
 * those files stay in storage unreferenced -- the same orphan BR-263 rule 5 accepts for a replaced
 * image (an orphan sweep is a later job). A re-run then picks new keys; nothing is lost.
 */
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { writeAuditLog } from '../../audit/auditLog.js';
import { config } from '../../config.js';
import { withTransaction, type Executor } from '../../db/pool.js';
import { cropsRepo } from '../../modules/crops/crops.repo.js';
import type { TransactionRunner } from '../../modules/crops/crops.service.js';
import { uploadsRepo } from '../../modules/uploads/uploads.repo.js';
import { storageKeyPrefixFor, UploadPurpose } from '../../modules/uploads/uploads.schema.js';
import { defaultBlobStorage, type BlobStorage } from '../../storage/blobStorage.js';
import { sniffMimeType } from '../../storage/imageProcessor.js';
import { CROP_IMAGES, CROP_IMAGES_ASSET_DIR, cropImageAssetPath, type CropImageSpec } from './cropImages.data.js';

export const CROP_IMAGES_AUDIT_ACTION = 'crop_taxonomy.crop_master.seed_image';

const PNG_MIME = 'image/png';

export interface CropImageAsset {
  slug: string;
  bytes: Buffer;
  sha256: string;
  sizeBytes: number;
}

/**
 * Reads and checks every asset BEFORE anything is written: a missing, non-PNG, undecodable or
 * metadata-carrying file stops the run with nothing changed.
 */
export async function loadCropImageAssets(
  data: readonly CropImageSpec[] = CROP_IMAGES,
  assetDir: string = CROP_IMAGES_ASSET_DIR,
): Promise<CropImageAsset[]> {
  const assets: CropImageAsset[] = [];
  for (const spec of data) {
    const file = cropImageAssetPath(spec.slug, assetDir);
    let bytes: Buffer;
    try {
      bytes = await readFile(file);
    } catch (error) {
      throw new Error(`crop-image seed: ${spec.slug}: cannot read ${file}: ${(error as Error).message}`);
    }
    if (sniffMimeType(bytes) !== PNG_MIME) {
      throw new Error(`crop-image seed: ${spec.slug}: ${file} is not a PNG`);
    }
    try {
      const meta = await sharp(bytes).metadata();
      if (meta.exif !== undefined || meta.xmp !== undefined || meta.iptc !== undefined) {
        throw new Error('it carries EXIF/XMP/IPTC metadata (BR-16)');
      }
      await sharp(bytes).raw().toBuffer(); // really decodes, not only the signature
    } catch (error) {
      throw new Error(`crop-image seed: ${spec.slug}: ${file} is not a usable PNG: ${(error as Error).message}`);
    }
    assets.push({
      slug: spec.slug,
      bytes,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      sizeBytes: bytes.length,
    });
  }
  return assets;
}

export interface CropImagesSeedReport {
  /** Crops that got an image in this run (a second run: []). */
  attached: Array<{ slug: string; imageKey: string; uploadId: string }>;
  /** Crops that already had an image and were left alone. */
  skippedHasImage: string[];
  /** Data slugs with no live crop_master row (nothing is created for them). */
  missingSlugs: string[];
}

export interface RunCropImagesSeedOptions {
  /** The transaction runner; default withTransaction (tests pass a savepoint runner). */
  runTx?: TransactionRunner;
  /** Where the bytes go; default the API's own blob storage (the one its signed URLs read). */
  storage?: Pick<BlobStorage, 'upload' | 'download'>;
  log?: (message: string) => void;
  data?: readonly CropImageSpec[];
  assetDir?: string;
}

async function seedOne(
  tx: Executor,
  asset: CropImageAsset,
  storage: Pick<BlobStorage, 'upload' | 'download'>,
  report: CropImagesSeedReport,
): Promise<void> {
  // Row lock: a concurrent admin edit of this crop's image waits for (or is waited on by) this
  // run, so the "is it empty?" decision below cannot be overtaken between the read and the write.
  const locked = await tx.query<{ id: string; image_key: string | null }>(
    `SELECT id, image_key FROM crop_master WHERE slug = $1 AND deleted_at IS NULL FOR UPDATE`,
    [asset.slug],
  );
  const crop = locked.rows[0];
  if (crop === undefined) {
    report.missingSlugs.push(asset.slug);
    return;
  }
  if (crop.image_key !== null && crop.image_key.trim() !== '') {
    report.skippedHasImage.push(asset.slug);
    return;
  }

  const imageKey = `${storageKeyPrefixFor(UploadPurpose.CROP_IMAGE)}${randomUUID()}.png`;
  await storage.upload(imageKey, asset.bytes, PNG_MIME);
  // Read it back: the key is only stored if the bytes are really there, unchanged (BR-263's
  // "the bytes are there IS the completion check").
  const stored = await storage.download(imageKey);
  if (stored === null || createHash('sha256').update(stored).digest('hex') !== asset.sha256) {
    throw new Error(`crop-image seed: ${asset.slug}: the stored bytes for ${imageKey} do not match the asset`);
  }

  const upload = await uploadsRepo.createUpload(tx, {
    storageKey: imageKey,
    bucket: config.AZURE_BLOB_CONTAINER,
    mimeType: PNG_MIME,
    sizeBytes: asset.sizeBytes,
    isPublic: false,
    entityType: 'crop_master',
    entityId: crop.id,
  });
  await cropsRepo.updateCropMaster(tx, crop.id, { imageKey });

  await writeAuditLog(tx, {
    actorId: null,
    actorType: 'SYSTEM',
    actionCode: CROP_IMAGES_AUDIT_ACTION,
    entityType: 'crop_master',
    entityId: crop.id,
    // The stored key, never a signed URL (BR-263 rule 4).
    before: { imageKey: crop.image_key },
    after: { imageKey, uploadId: upload.id, sha256: asset.sha256, asset: `db/seed/assets/crop-images/${asset.slug}.png` },
    changedFields: ['imageKey'],
  });

  report.attached.push({ slug: asset.slug, imageKey, uploadId: upload.id });
}

export async function runCropImagesSeed(options: RunCropImagesSeedOptions = {}): Promise<CropImagesSeedReport> {
  // eslint-disable-next-line no-console
  const log = options.log ?? ((message: string) => console.log(message));
  const runTx: TransactionRunner = options.runTx ?? withTransaction;
  const storage = options.storage ?? defaultBlobStorage;
  const assets = await loadCropImageAssets(options.data ?? CROP_IMAGES, options.assetDir ?? CROP_IMAGES_ASSET_DIR);

  const report: CropImagesSeedReport = { attached: [], skippedHasImage: [], missingSlugs: [] };
  await runTx(async (tx) => {
    for (const asset of assets) await seedOne(tx, asset, storage, report);
  });

  for (const a of report.attached) log(`  ${a.slug}: ${a.imageKey}`);
  if (report.skippedHasImage.length > 0) log(`  already had an image (left alone): ${report.skippedHasImage.join(', ')}`);
  if (report.missingSlugs.length > 0) log(`  no crop_master row for: ${report.missingSlugs.join(', ')}`);
  log(`crop-image seed: ${report.attached.length} crop(s) given an image, ${report.skippedHasImage.length} skipped`);
  return report;
}
