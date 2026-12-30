/**
 * BR-263: the crop image on Add / Edit Crop Type, everything that is not
 * drawing. Picking (JPEG / PNG / WebP only), uploading as `CROP_IMAGE` through
 * the shared signed-upload pipeline, turning a failure into one of three
 * messages, and a small state model whose `cropImageSaveField()` gives the exact
 * `imageUploadId` POST / PATCH /admin/crop-master sends.
 *
 * Same pick -> local copy -> fetch bytes -> sign + PUT dance as the community
 * post media (../community/adminGroupMedia.ts).
 *
 * Size: POST /uploads/sign is the authority and answers 422 VALIDATION_FAILED on
 * `body.sizeBytes` before any byte is sent, which classifyCropImageError() reports
 * as "too large". The client also checks UPLOAD_MAX_BYTES first, so an oversized
 * photo fails at once instead of after a round trip. That limit comes from
 * @tohfa/shared-types, the same constant the API's sign schema uses, so the two
 * cannot drift; never copy the number here.
 */
import { errorCodes, isErrorWithCode, keepLocalCopy, pick, types } from '@react-native-documents/picker';
import { UPLOAD_MAX_BYTES } from '@tohfa/shared-types';
import { ApiError } from '../../../../shell/api/client';
import { uploadSignedFile, type UploadPurpose } from '../../../../shell/uploads/signedUpload';

/** The only content types the server signs for CROP_IMAGE. Not a threshold: the contract's allow-list. */
export type CropImageContentType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface PickedCropImage {
  /** A local copy when the picker could make one, else the picked uri. */
  uri: string;
  name: string;
  contentType: CropImageContentType;
  /** The size the picker reported, or null when it did not say. */
  sizeBytes: number | null;
}

export type CropImageErrorKind = 'tooLarge' | 'wrongType' | 'failed';

export type PickCropImageOutcome =
  | { kind: 'picked'; file: PickedCropImage }
  | { kind: 'cancelled' }
  | { kind: 'wrongType' }
  | { kind: 'failed' };

export type UploadCropImageOutcome = { kind: 'uploaded'; uploadId: string } | { kind: 'error'; error: CropImageErrorKind };

const BY_MIME: Record<string, CropImageContentType> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
};
const BY_EXTENSION: Record<string, CropImageContentType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/**
 * The content type to sign for, or undefined when the file is not one of the three.
 * The picker's mime wins; the extension is only a fallback for a picker that gives none
 * (a .jpg the picker calls image/heic is a HEIC photo renamed, and the server would refuse it).
 */
export function cropImageContentTypeFor(name: string, mime: string | null | undefined): CropImageContentType | undefined {
  if (typeof mime === 'string' && mime.trim() !== '') return BY_MIME[mime.trim().toLowerCase()];
  const dot = name.lastIndexOf('.');
  return dot < 0 ? undefined : BY_EXTENSION[name.slice(dot + 1).toLowerCase()];
}

function fileNameFromUri(uri: string): string {
  const segments = uri.split('/');
  return decodeURIComponent(segments[segments.length - 1] ?? uri);
}

export async function pickCropImage(): Promise<PickCropImageOutcome> {
  try {
    const [picked] = await pick({ type: [types.images], allowMultiSelection: false });
    if (!picked) return { kind: 'cancelled' };
    const name = picked.name ?? fileNameFromUri(picked.uri);
    const contentType = cropImageContentTypeFor(name, picked.type);
    if (contentType === undefined) return { kind: 'wrongType' };

    let uri = picked.uri;
    try {
      const [copied] = await keepLocalCopy({ files: [{ uri: picked.uri, fileName: name }], destination: 'cachesDirectory' });
      if (copied?.status === 'success') uri = copied.localUri;
    } catch {
      // Keep the picked uri: fetch() can usually still read it.
    }
    const sizeBytes = typeof picked.size === 'number' ? picked.size : null;
    return { kind: 'picked', file: { uri, name, contentType, sizeBytes } };
  } catch (err) {
    if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return { kind: 'cancelled' };
    return { kind: 'failed' };
  }
}

/** Which of the three messages a failed sign / PUT gets. */
export function classifyCropImageError(err: unknown): CropImageErrorKind {
  if (!(err instanceof ApiError)) return 'failed';
  if (err.status === 413 || err.is('PAYLOAD_TOO_LARGE')) return 'tooLarge';
  if (err.is('VALIDATION_FAILED')) {
    const fields = err.fieldErrors;
    if ('sizeBytes' in fields) return 'tooLarge';
    if ('contentType' in fields) return 'wrongType';
  }
  return 'failed';
}

/**
 * True when POST / PATCH /admin/crop-master refused the `imageUploadId` itself (422 on
 * `body.imageUploadId`: unknown, not this admin's, already used, or not a CROP_IMAGE),
 * so the screen can say "upload the image again" instead of a generic validation error.
 */
export function isCropImageUploadIdRejected(err: unknown): boolean {
  return err instanceof ApiError && err.is('VALIDATION_FAILED') && 'imageUploadId' in err.fieldErrors;
}

/** Signs and PUTs the picked image as CROP_IMAGE. Never throws: a failure comes back classified. */
export function uploadCropImage(file: PickedCropImage, onProgress?: (pct: number) => void): Promise<UploadCropImageOutcome> {
  return uploadPickedImageAs('CROP_IMAGE', file, onProgress);
}

/**
 * The image purposes that share this pick / size / classify pipeline: the crop
 * image (BR-263), a learning article's photos (BR-269) and a quality check's
 * photos (BR-314, ../warehouse/receiving-qc/qcPhotoUpload.ts). All sign the same
 * three content types under the same shared size limit.
 */
export type PickedImagePurpose = Extract<UploadPurpose, 'CROP_IMAGE' | 'ARTICLE_IMAGE' | 'QC_PHOTO' | 'DAILY_TIP_IMAGE'>;

/** Signs and PUTs a picked image under `purpose`. Never throws: a failure comes back classified. */
export async function uploadPickedImageAs(
  purpose: PickedImagePurpose,
  file: PickedCropImage,
  onProgress?: (pct: number) => void,
): Promise<UploadCropImageOutcome> {
  // Over the shared sign limit: the server would 422 it, so say so without reading or signing.
  if (file.sizeBytes !== null && file.sizeBytes > UPLOAD_MAX_BYTES) return { kind: 'error', error: 'tooLarge' };
  let bytes: Uint8Array;
  try {
    const response = await fetch(file.uri);
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    return { kind: 'error', error: 'failed' };
  }
  // The picker does not always report a size; the bytes read are the real one.
  if (bytes.length > UPLOAD_MAX_BYTES) return { kind: 'error', error: 'tooLarge' };
  try {
    const target = await uploadSignedFile(
      { purpose, contentType: file.contentType, sizeBytes: bytes.length, fileName: file.name, data: bytes },
      onProgress ? { onProgress: (pct) => onProgress(pct) } : {},
    );
    return { kind: 'uploaded', uploadId: target.id };
  } catch (err) {
    return { kind: 'error', error: classifyCropImageError(err) };
  }
}

// ---------------------------------------------------------------------------
// The control's state
// ---------------------------------------------------------------------------

/** A state the control rests in: no image, the crop's stored image, or a new upload ready to save. */
export type StableCropImageState =
  | { kind: 'empty' }
  | { kind: 'existing'; remoteUrl: string }
  | { kind: 'ready'; localUri: string; uploadId: string };

export type CropImageState =
  | StableCropImageState
  | { kind: 'uploading'; localUri: string; pct: number; file: PickedCropImage; previous: StableCropImageState }
  /** `previous` is what the control showed before; `file` is set when Retry can re-send the same file. */
  | { kind: 'error'; error: CropImageErrorKind; previous: StableCropImageState; file?: PickedCropImage };

export type CropImageEvent =
  | { type: 'uploadStarted'; file: PickedCropImage }
  | { type: 'progress'; pct: number }
  | { type: 'uploadSucceeded'; uploadId: string }
  | { type: 'uploadFailed'; error: CropImageErrorKind }
  | { type: 'pickRejected'; error: CropImageErrorKind }
  | { type: 'removed' };

/** Empty for a new crop (or one without an image), else the crop's signed image URL. */
export function initialCropImageState(imageUrl: string | null | undefined): CropImageState {
  return typeof imageUrl === 'string' && imageUrl !== '' ? { kind: 'existing', remoteUrl: imageUrl } : { kind: 'empty' };
}

function stableOf(state: CropImageState): StableCropImageState {
  return state.kind === 'uploading' || state.kind === 'error' ? state.previous : state;
}

export function cropImageReducer(state: CropImageState, event: CropImageEvent): CropImageState {
  switch (event.type) {
    case 'uploadStarted':
      return { kind: 'uploading', localUri: event.file.uri, pct: 0, file: event.file, previous: stableOf(state) };
    case 'progress':
      return state.kind === 'uploading' ? { ...state, pct: Math.max(0, Math.min(100, Math.round(event.pct))) } : state;
    case 'uploadSucceeded':
      return state.kind === 'uploading' ? { kind: 'ready', localUri: state.localUri, uploadId: event.uploadId } : state;
    case 'uploadFailed':
      return state.kind === 'uploading' ? { kind: 'error', error: event.error, previous: state.previous, file: state.file } : state;
    case 'pickRejected':
      return { kind: 'error', error: event.error, previous: stableOf(state) };
    case 'removed':
      return state.kind === 'uploading' ? state : { kind: 'empty' };
  }
}

export function isCropImageUploading(state: CropImageState): boolean {
  return state.kind === 'uploading';
}

/** What the thumbnail shows: the local file while / after uploading, the signed URL of the stored image, else nothing. */
export function previewUriOf(state: CropImageState): string | undefined {
  switch (state.kind) {
    case 'uploading':
    case 'ready':
      return state.localUri;
    case 'existing':
      return state.remoteUrl;
    case 'error':
      return previewUriOf(state.previous);
    case 'empty':
      return undefined;
  }
}

/**
 * The `imageUploadId` Save sends, by the API contract:
 *   - undefined: leave it out (nothing changed, or a create without an image);
 *   - a uuid:    a new image was uploaded (set / replace);
 *   - null:      the crop had an image when the form opened and it was removed (PATCH only).
 * `hadImageOnOpen` is false on create, so create never gets null. A failed attempt
 * falls back to what was there before it. While uploading it is undefined; the screen
 * keeps Save disabled until the upload settles.
 */
export function cropImageSaveField(state: CropImageState, hadImageOnOpen: boolean): string | null | undefined {
  if (state.kind === 'uploading') return undefined;
  const stable = stableOf(state);
  if (stable.kind === 'ready') return stable.uploadId;
  if (stable.kind === 'existing') return undefined;
  return hadImageOnOpen ? null : undefined;
}
