import crypto from 'node:crypto';
import path from 'node:path';
import type { Actor } from '../../auth/requireAuth.js';
import { config } from '../../config.js';
import { logger } from '../../logger.js';
import { pool } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { defaultBlobStorage, type BlobStorage } from '../../storage/blobStorage.js';
import { maxVoiceNoteBytes } from '../../storage/audioProbe.js';
import { isAllowedMimeType, sniffMimeType, stripExifAndGps } from '../../storage/imageProcessor.js';
import { resolveScope } from '../../rbac/requirePermission.js';
import { farmDiaryRepo } from '../farm-diary/farm-diary.repo.js';
import { uploadsRepo, type UploadsRepo } from './uploads.repo.js';
import {
  AUDIO_MIME_TYPES,
  AUDIO_ONLY_PURPOSES,
  IMAGE_ONLY_PURPOSES,
  PURPOSE_SIGN_PERMISSION,
  type UploadPurpose,
  isAllowedAudioMimeType,
  storageKeyPrefixFor,
  type SignUploadBody,
  type SignUploadResponse,
} from './uploads.schema.js';

function getExtension(purpose: UploadPurpose, mimeType: string, fileName?: string): string {
  if (AUDIO_ONLY_PURPOSES.has(purpose)) {
    return '.m4a';
  }
  if (fileName !== undefined && fileName.length > 0) {
    const parsedExt = path.extname(fileName).toLowerCase();
    if (parsedExt.length > 0 && /^\.[a-z0-9]+$/.test(parsedExt)) {
      return parsedExt;
    }
  }

  switch (mimeType) {
    case 'image/jpeg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'application/pdf':
      return '.pdf';
    default:
      return '.bin';
  }
}

/**
 * Who/what an upload is recorded against. Exactly one of `uploadedBy` (a real,
 * logged-in user -- the normal `POST /uploads/sign` path) or `entityType`/`entityId`
 * (some other row that owns the upload instead -- e.g. a not-yet-approved farmer
 * application, which by definition has no user account yet) is expected to be set;
 * `uploads.uploaded_by` is nullable and `entity_type`/`entity_id` exist specifically
 * for this "tie an upload to something other than a user" case
 * (see `db/migrations/0008_platform.sql`).
 */
export interface UploadOwnership {
  uploadedBy?: string | undefined;
  entityType?: string | undefined;
  entityId?: string | undefined;
  isPublic: boolean;
}

export interface UploadsService {
  signUpload(actor: Actor, input: SignUploadBody): Promise<SignUploadResponse>;
  /**
   * The shared core of `signUpload`, generalised to any owner -- used directly by
   * callers that have no `Actor` at all (e.g. farmer-applications' pre-account
   * registration upload endpoint), which sign on behalf of an application row
   * instead of a logged-in user.
   */
  signUploadForOwner(ownership: UploadOwnership, input: SignUploadBody): Promise<SignUploadResponse>;
  processAndSanitizeImage(key: string, buffer: Buffer): Promise<{ sanitizedBuffer: Buffer; mimeType: string }>;
}

export interface UploadsServiceOptions {
  getVoiceNoteMaxSeconds?: () => Promise<number>;
}

export function createUploadsService(
  storage: BlobStorage = defaultBlobStorage,
  repo: UploadsRepo = uploadsRepo,
  options: UploadsServiceOptions = {},
): UploadsService {
  const getVoiceNoteMaxSeconds =
    options.getVoiceNoteMaxSeconds ?? (() => farmDiaryRepo.getVoiceNoteMaxSeconds(pool));

  async function signUploadForOwner(
    ownership: UploadOwnership,
    input: SignUploadBody,
  ): Promise<SignUploadResponse> {
    const isAudioMime = isAllowedAudioMimeType(input.contentType);
    if (!isAllowedMimeType(input.contentType) && !isAudioMime) {
      throw new AppError('VALIDATION_FAILED', {
        status: 422,
        detail: `contentType '${input.contentType}' is not permitted.`,
      });
    }

    if (AUDIO_ONLY_PURPOSES.has(input.purpose)) {
      // BR-272 (V9): anonymous applicant uploads can never sign DIARY_VOICE_NOTE.
      if (ownership.uploadedBy === undefined) {
        throw new AppError('FORBIDDEN', {
          detail: `Signing ${input.purpose} requires an authenticated farmer account.`,
        });
      }
      if (!isAudioMime) {
        const detail = `purpose ${input.purpose} accepts only AAC/M4A audio (${AUDIO_MIME_TYPES.join(', ')}).`;
        throw new AppError('VALIDATION_FAILED', { detail, errors: { 'body.contentType': [detail] } });
      }
      const maxSeconds = await getVoiceNoteMaxSeconds();
      const maxBytes = maxVoiceNoteBytes(maxSeconds);
      if (input.sizeBytes > maxBytes) {
        const detail = `Voice note size must not exceed ${maxBytes} bytes (${maxSeconds}s limit).`;
        throw new AppError('VALIDATION_FAILED', { detail, errors: { 'body.sizeBytes': [detail] } });
      }
    } else if (isAudioMime) {
      const detail = `contentType '${input.contentType}' is only permitted for audio upload purposes.`;
      throw new AppError('VALIDATION_FAILED', { detail, errors: { 'body.contentType': [detail] } });
    }

    // BR-263: an image-only purpose refuses a PDF here, before a target exists to PUT to.
    if (IMAGE_ONLY_PURPOSES.has(input.purpose) && !input.contentType.startsWith('image/')) {
      const detail = `purpose ${input.purpose} accepts only JPEG, PNG or WebP images.`;
      throw new AppError('VALIDATION_FAILED', { detail, errors: { 'body.contentType': [detail] } });
    }

    // Generate server-side UUID storage key to prevent path traversal
    const ext = getExtension(input.purpose, input.contentType, input.fileName);
    const uuid = crypto.randomUUID();
    const storageKey = `${storageKeyPrefixFor(input.purpose)}${uuid}${ext}`;

    const uploadTarget = await storage.generateUploadTarget({
      key: storageKey,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
      purpose: input.purpose,
      expiresInMinutes: 15,
    });

    // Record in the uploads audit table. The row's `id` is what a caller must
    // send back (e.g. `photoUploadId`) when creating the parent record that
    // owns this upload -- see this function's return below.
    const createdUpload = await repo.createUpload(pool, {
      storageKey,
      bucket: config.AZURE_BLOB_CONTAINER,
      mimeType: input.contentType,
      sizeBytes: input.sizeBytes,
      uploadedBy: ownership.uploadedBy,
      isPublic: ownership.isPublic,
      entityType: ownership.entityType,
      entityId: ownership.entityId,
    });

    return { ...uploadTarget, id: createdUpload.id };
  }

  return {
    async signUpload(actor, input) {
      // BR-263: some purposes need the permission of the record they will be attached to, on top
      // of the route's `upload.signed_url.create`. Resolved from docs/rbac.json, not a role test.
      const extraPermission = PURPOSE_SIGN_PERMISSION[input.purpose];
      if (extraPermission !== undefined && resolveScope(actor, extraPermission) === null) {
        throw new AppError('FORBIDDEN', {
          detail: `Uploading a ${input.purpose} needs the ${extraPermission} permission.`,
        });
      }

      // BR-259: a farmer's own profile photo is a face that may sit next to a farm identity, so
      // it is never recorded as a public upload; it is served only as a short-lived signed URL
      // on GET /farmers/me. A customer's PROFILE_PHOTO keeps its existing flag (BR-160).
      // BR-299: STAFF_PHOTO and STAFF_DOCUMENT are deliberately absent from the public list below.
      const isFarmerProfilePhoto = input.purpose === 'PROFILE_PHOTO' && actor.farmerId !== null;
      const isPublic =
        input.purpose === 'LISTING_PHOTO' ||
        (input.purpose === 'PROFILE_PHOTO' && !isFarmerProfilePhoto) ||
        input.purpose === 'POD_PHOTO';

      return signUploadForOwner({ uploadedBy: actor.userId, isPublic }, input);
    },

    signUploadForOwner,

    async processAndSanitizeImage(key, buffer) {
      // Validate magic bytes to avoid MIME spoofing
      const detectedMime = sniffMimeType(buffer);
      if (detectedMime === null || !detectedMime.startsWith('image/')) {
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'File content does not match a valid image format.',
        });
      }

      // BR-16: Re-encode image and strip all EXIF and GPS tags. A header that sniffs as an image
      // does not make the rest decodable: a cut-off file (a partial or chunked PUT, an aborted
      // upload) makes sharp throw, which used to surface as a bare 500 INTERNAL. It is the
      // client's bytes that are wrong, so it is a 422 the app can explain, logged with enough
      // context to diagnose in the dev log.
      let sanitized: Awaited<ReturnType<typeof stripExifAndGps>>;
      try {
        sanitized = await stripExifAndGps(buffer);
      } catch (err) {
        logger.warn(
          { err, storageKey: key, sniffedMime: detectedMime, bytes: buffer.length },
          'image upload could not be decoded for EXIF/GPS stripping (truncated or corrupt)',
        );
        throw new AppError('VALIDATION_FAILED', {
          status: 422,
          detail: 'The image could not be read: the file is incomplete or corrupt. Please upload it again.',
        });
      }
      const { buffer: sanitizedBuffer, mimeType } = sanitized;

      // Save stripped buffer back to storage
      await storage.upload(key, sanitizedBuffer, mimeType);

      return { sanitizedBuffer, mimeType };
    },
  };
}

export const uploadsService = createUploadsService();
