import { z } from 'zod';
import { UPLOAD_MAX_BYTES, UPLOAD_MAX_MEBIBYTES } from '@tohfa/shared-types';
import { ALLOWED_MIME_TYPES } from '../../storage/imageProcessor.js';

export const AUDIO_MIME_TYPES = ['audio/mp4', 'audio/x-m4a', 'audio/aac'] as const;
export type AudioMimeType = (typeof AUDIO_MIME_TYPES)[number];

export const SIGN_UPLOAD_MIME_TYPES = [...ALLOWED_MIME_TYPES, ...AUDIO_MIME_TYPES] as const;

export function isAllowedAudioMimeType(mime: string): mime is AudioMimeType {
  return (AUDIO_MIME_TYPES as readonly string[]).includes(mime);
}

export const UploadPurpose = {
  FARMER_DOCUMENT: 'FARMER_DOCUMENT',
  CERTIFICATE: 'CERTIFICATE',
  LISTING_PHOTO: 'LISTING_PHOTO',
  GRN_PHOTO: 'GRN_PHOTO',
  QC_PHOTO: 'QC_PHOTO',
  /** BR-314: a photo of ONE point of a quality check (`items[].photoUploadIds`), private, image only. */
  QC_ITEM_PHOTO: 'QC_ITEM_PHOTO',
  POD_PHOTO: 'POD_PHOTO',
  PROFILE_PHOTO: 'PROFILE_PHOTO',
  ISSUE_PHOTO: 'ISSUE_PHOTO',
  DIARY_PHOTO: 'DIARY_PHOTO',
  DIARY_VOICE_NOTE: 'DIARY_VOICE_NOTE',
  SOIL_TEST_REPORT: 'SOIL_TEST_REPORT',
  PEST_PHOTO: 'PEST_PHOTO',
  WORKER_PHOTO: 'WORKER_PHOTO',
  WORKER_ID_PROOF: 'WORKER_ID_PROOF',
  /** Optional report file attached to an audit (typically an external agency's own report). */
  AUDIT_REPORT: 'AUDIT_REPORT',
  /** A warehouse compliance or property document (licence, FSSAI, lease ...) (BR-105). */
  WAREHOUSE_DOCUMENT: 'WAREHOUSE_DOCUMENT',
  /** Supporting document/image attached to an approved inputs catalogue item (D11). */
  INPUT_DOCUMENT: 'INPUT_DOCUMENT',
  /** Photo or PDF document shared by a farmer in a learning group post. */
  GROUP_POST_MEDIA: 'GROUP_POST_MEDIA',
  /** BR-263: the one image of a crop type (crop_master.image_key), uploaded by an admin. */
  CROP_IMAGE: 'CROP_IMAGE',
  /** A warehouse staff member's photo, attached at create or by PATCH (BR-299). Always private. */
  STAFF_PHOTO: 'STAFF_PHOTO',
  /** A file for a warehouse staff record (ID, address, bank proof ...), attached at create (BR-299). Always private. */
  STAFF_DOCUMENT: 'STAFF_DOCUMENT',
  /** BR-269: a photo (cover or extra) of a learning article, uploaded by an admin. */
  ARTICLE_IMAGE: 'ARTICLE_IMAGE',
  /** BR-332: the one photo of a Tip of the Day card, uploaded by an admin. */
  DAILY_TIP_IMAGE: 'DAILY_TIP_IMAGE',
} as const;

export type UploadPurpose = (typeof UploadPurpose)[keyof typeof UploadPurpose];

/**
 * The `uploads` table has no purpose column: the purpose an upload was signed
 * for is recorded as the first segment of its storage key
 * (`<purpose lower-cased>/<uuid><ext>`, uploads.service.ts). These two
 * functions are the only place that encoding is written and read, so a
 * consumer that must check what an upload was signed for (BR-137i) cannot
 * drift from the signer.
 */
export function storageKeyPrefixFor(purpose: UploadPurpose): string {
  return `${purpose.toLowerCase()}/`;
}

/** The purpose a storage key was signed for, or null when its prefix is not a known purpose. */
export function uploadPurposeOfStorageKey(storageKey: string): UploadPurpose | null {
  const slash = storageKey.indexOf('/');
  if (slash <= 0) return null;
  const prefix = storageKey.slice(0, slash);
  for (const purpose of Object.values(UploadPurpose)) {
    if (storageKeyPrefixFor(purpose) === `${prefix}/`) return purpose;
  }
  return null;
}

/**
 * Purposes that may only carry an image (JPEG/PNG/WebP), never a PDF. Checked when signing, so a
 * wrong file type is refused before any bytes move.
 */
export const IMAGE_ONLY_PURPOSES: ReadonlySet<UploadPurpose> = new Set([
  UploadPurpose.CROP_IMAGE,
  UploadPurpose.ARTICLE_IMAGE,
  UploadPurpose.DAILY_TIP_IMAGE,
  // BR-314: a quality check photo is attached only if it is a JPEG/PNG/WebP, so a PDF is refused
  // at signing rather than after its bytes were sent.
  UploadPurpose.QC_PHOTO,
  // BR-314: the receipt's and a check point's photos are attached the same way, so a PDF is refused at signing too.
  UploadPurpose.GRN_PHOTO,
  UploadPurpose.QC_ITEM_PHOTO,
]);

/**
 * BR-272: purposes that may only carry an AAC/M4A voice note (AUDIO_MIME_TYPES).
 */
export const AUDIO_ONLY_PURPOSES: ReadonlySet<UploadPurpose> = new Set([
  UploadPurpose.DIARY_VOICE_NOTE,
]);

/**
 * BR-263: purposes whose signing needs a permission BEYOND `upload.signed_url.create` (the route's
 * gate, granted to every role). The extra code is the one that guards what the upload will be
 * attached to, read from docs/rbac.json like any other check (resolveScope), never a role test:
 * a CROP_IMAGE can only become a crop type's image, which only `admin.crop_taxonomy.manage` may set;
 * an ARTICLE_IMAGE can only become a learning article's photo, which only `learning.admin.manage`
 * may set (BR-269); a DIARY_VOICE_NOTE may only be recorded/attached by a user with
 * `farmer.diary.create_own` (BR-272); a QC_PHOTO can only become a quality check's photo, which only
 * `inventory.quality_check.perform` may record (BR-314); a GRN_PHOTO can only become a goods receipt's
 * photo, which only `inventory.goods_receipt.record` may record, and a QC_ITEM_PHOTO a quality
 * check point's photo, recorded under `inventory.quality_check.perform` (BR-314).
 */
export const PURPOSE_SIGN_PERMISSION: Readonly<Partial<Record<UploadPurpose, string>>> = {
  [UploadPurpose.CROP_IMAGE]: 'admin.crop_taxonomy.manage',
  [UploadPurpose.ARTICLE_IMAGE]: 'learning.admin.manage',
  // BR-332: a DAILY_TIP_IMAGE can only become a Tip of the Day photo, which only `daily_tips.manage` may set.
  [UploadPurpose.DAILY_TIP_IMAGE]: 'daily_tips.manage',
  [UploadPurpose.DIARY_VOICE_NOTE]: 'farmer.diary.create_own',
  [UploadPurpose.QC_PHOTO]: 'inventory.quality_check.perform',
  [UploadPurpose.GRN_PHOTO]: 'inventory.goods_receipt.record',
  [UploadPurpose.QC_ITEM_PHOTO]: 'inventory.quality_check.perform',
};

export const signUploadBody = z.object({
  purpose: z.enum([
    UploadPurpose.FARMER_DOCUMENT,
    UploadPurpose.CERTIFICATE,
    UploadPurpose.LISTING_PHOTO,
    UploadPurpose.GRN_PHOTO,
    UploadPurpose.QC_PHOTO,
    UploadPurpose.QC_ITEM_PHOTO,
    UploadPurpose.POD_PHOTO,
    UploadPurpose.PROFILE_PHOTO,
    UploadPurpose.ISSUE_PHOTO,
    UploadPurpose.DIARY_PHOTO,
    UploadPurpose.DIARY_VOICE_NOTE,
    UploadPurpose.SOIL_TEST_REPORT,
    UploadPurpose.PEST_PHOTO,
    UploadPurpose.WORKER_PHOTO,
    UploadPurpose.WORKER_ID_PROOF,
    UploadPurpose.AUDIT_REPORT,
    UploadPurpose.WAREHOUSE_DOCUMENT,
    UploadPurpose.INPUT_DOCUMENT,
    UploadPurpose.GROUP_POST_MEDIA,
    UploadPurpose.CROP_IMAGE,
    UploadPurpose.STAFF_PHOTO,
    UploadPurpose.STAFF_DOCUMENT,
    UploadPurpose.ARTICLE_IMAGE,
    UploadPurpose.DAILY_TIP_IMAGE,
  ]),
  contentType: z.enum(SIGN_UPLOAD_MIME_TYPES, {
    errorMap: () => ({
      message: `contentType must be one of: ${SIGN_UPLOAD_MIME_TYPES.join(', ')}`,
    }),
  }),
  sizeBytes: z.number().int().min(1).max(UPLOAD_MAX_BYTES, {
    message: `File size must not exceed ${UPLOAD_MAX_MEBIBYTES} MiB (${UPLOAD_MAX_BYTES} bytes).`,
  }),
  fileName: z.string().max(200).optional(),
});
export type SignUploadBody = z.infer<typeof signUploadBody>;

export const signUploadResponse = z.object({
  // The `uploads` table row id this signed target was recorded against
  // (uploads.repo.ts's `createUpload` `RETURNING id`) -- surfaced so callers
  // that must create a photo/document *before* the parent record exists
  // (pest detections, soil test lab reports, workforce id proof/photos) can
  // send it back as e.g. `photoUploadId`/`labReportUploadId` when they create
  // that parent record. Previously discarded; see uploads.service.ts's
  // `signUploadForOwner`.
  id: z.string().uuid(),
  uploadUrl: z.string().url(),
  fileUrl: z.string().url(),
  storageKey: z.string(),
  method: z.enum(['PUT', 'POST']),
  headers: z.record(z.string()),
  expiresAt: z.string().datetime(),
  resumable: z.boolean(),
});
export type SignUploadResponse = z.infer<typeof signUploadResponse>;
