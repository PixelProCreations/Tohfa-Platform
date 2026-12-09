/**
 * BR-263: a crop type's one image (crop_master.image_key), shared by every module that
 * serializes a crop type: the admin crop master, the farmer crop pickers and the customer catalog.
 *
 * Two jobs, kept in one place so no module grows its own variant:
 *
 *   1. ATTACH. `resolveCropImageUpload` turns a client's `imageUploadId` into the storage key to
 *      store, or refuses with 422 before anything is written. The upload must be the caller's
 *      own (uploads.uploaded_by), signed for CROP_IMAGE (the key prefix, BR-137i's encoding),
 *      recorded as an image type, and its bytes must be in storage and really be a JPEG/PNG/WebP
 *      (magic bytes, never the client's content type). There is no separate "complete" call in
 *      the upload flow (sign -> PUT), so "the bytes are there" IS the completion check.
 *      BR-16: if the stored bytes still carry EXIF/XMP/IPTC (the Azure direct-PUT path never
 *      passes the mock route that strips them), they are stripped and written back here.
 *
 *   2. SERVE. `createCropImageSigner` turns a stored key into a short-lived signed read URL,
 *      with the same storage helper and the same 15-minute lifetime as the other signed file
 *      URLs (farmer documents, certificates, soil reports). The key itself never leaves the API.
 *      Caching follows the storage read route (`Cache-Control: private, no-store`) and, on Azure,
 *      the SAS URL's own expiry: nothing crop-specific.
 *
 * Replacing or removing an image only rewrites crop_master.image_key. The old object is NOT
 * deleted synchronously (an orphan sweep is a later job), so a rollback never loses a file.
 */
import sharp from 'sharp';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { defaultBlobStorage, type BlobStorage } from '../../storage/blobStorage.js';
import { sniffMimeType, stripExifAndGps } from '../../storage/imageProcessor.js';
import { uploadsRepo, type UploadsRepo } from '../uploads/uploads.repo.js';
import { UploadPurpose, uploadPurposeOfStorageKey } from '../uploads/uploads.schema.js';

/** Same lifetime as every other signed file URL the API mints (READ_URL_TTL_MINUTES elsewhere). */
export const CROP_IMAGE_READ_URL_TTL_MINUTES = 15;

/** The image types a crop image may be (the CROP_IMAGE sign call refuses anything else too). */
export const CROP_IMAGE_MIME_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

/** A stored key -> its signed read URL; null in, null out. */
export type CropImageSigner = (imageKey: string | null | undefined) => Promise<string | null>;

export function createCropImageSigner(storage: Pick<BlobStorage, 'generateReadUrl'> = defaultBlobStorage): CropImageSigner {
  return async (imageKey) =>
    imageKey === null || imageKey === undefined || imageKey.length === 0
      ? null
      : storage.generateReadUrl(imageKey, CROP_IMAGE_READ_URL_TTL_MINUTES);
}

export const signCropImage: CropImageSigner = createCropImageSigner();

export interface CropImageAttachDeps {
  uploads: Pick<UploadsRepo, 'findById'>;
  storage: Pick<BlobStorage, 'download' | 'upload'>;
}

export const defaultCropImageAttachDeps: CropImageAttachDeps = { uploads: uploadsRepo, storage: defaultBlobStorage };

function rejected(detail: string): AppError {
  return new AppError('VALIDATION_FAILED', { detail, errors: { 'body.imageUploadId': [detail] } });
}

/** True when the image still carries metadata that could identify a place or device. */
async function carriesMetadata(buffer: Buffer): Promise<boolean> {
  const meta = await sharp(buffer).metadata();
  return meta.exif !== undefined || meta.xmp !== undefined || meta.iptc !== undefined;
}

/**
 * BR-263: the storage key of `uploadId` if it may become a crop image for `userId`, else 422
 * VALIDATION_FAILED on `body.imageUploadId`. Every refusal looks the same to the caller as
 * far as other users' uploads go: "not one of yours" does not say whether the id exists.
 */
export async function resolveCropImageUpload(
  db: Executor,
  deps: CropImageAttachDeps,
  userId: string,
  uploadId: string,
): Promise<string> {
  const upload = await deps.uploads.findById(db, uploadId);
  if (upload === null || upload.uploaded_by !== userId) {
    throw rejected('imageUploadId does not reference an upload you own.');
  }
  if (uploadPurposeOfStorageKey(upload.storage_key) !== UploadPurpose.CROP_IMAGE) {
    throw rejected('imageUploadId must be an upload signed with purpose CROP_IMAGE.');
  }
  if (!CROP_IMAGE_MIME_TYPES.includes(upload.mime_type)) {
    throw rejected('imageUploadId must be a JPEG, PNG or WebP image.');
  }

  const bytes = await deps.storage.download(upload.storage_key);
  if (bytes === null || bytes.length === 0) {
    throw rejected('The image for imageUploadId has not finished uploading.');
  }
  const sniffed = sniffMimeType(bytes);
  if (sniffed === null || !CROP_IMAGE_MIME_TYPES.includes(sniffed)) {
    throw rejected('The file for imageUploadId is not a readable JPEG, PNG or WebP image.');
  }

  // BR-16: an image that reached storage without passing the stripping route is cleaned here,
  // before any role can be served it. Re-encoding keeps the format (stripExifAndGps), so the
  // key's extension stays true.
  let hasMetadata: boolean;
  try {
    hasMetadata = await carriesMetadata(bytes);
  } catch {
    throw rejected('The file for imageUploadId is not a readable JPEG, PNG or WebP image.');
  }
  if (hasMetadata) {
    const clean = await stripExifAndGps(bytes);
    await deps.storage.upload(upload.storage_key, clean.buffer, clean.mimeType);
  }

  return upload.storage_key;
}
