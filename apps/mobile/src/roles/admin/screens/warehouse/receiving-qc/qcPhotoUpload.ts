/**
 * BR-314: the Receiving wizard's "Quality Check Photos", everything that is not
 * drawing. Pure apart from the injected upload, so plain-Node vitest drives it
 * (../../../tests/qc_photo_upload.test.ts).
 *
 * Picking, the JPEG / PNG / WebP allow-list, the shared size limit and failure
 * classification are the crop image's (../../produce/cropImageUpload.ts); a QC
 * photo is only signed under another purpose, QC_PHOTO. Each photo is uploaded
 * the moment it is picked, so the quality check submit sends upload ids only:
 * a retried submit (./submission.ts) re-sends the same ids and never uploads a
 * photo twice. The ids keep the order the photos were added in, so the same
 * photos give the same body and the same Idempotency-Key (mappers.ts
 * createReceivingKeyRing).
 *
 * The server checks every id again (own upload, QC_PHOTO, image bytes present,
 * EXIF/GPS stripped) and answers the stored photos as signed read URLs.
 */
import type { QualityCheckCreate } from '../../../api/receiving';
import {
  pickCropImage,
  uploadPickedImageAs,
  type CropImageErrorKind,
  type PickCropImageOutcome,
  type PickedCropImage,
  type UploadCropImageOutcome,
} from '../../produce/cropImageUpload';

/**
 * The most photos one quality check takes. Mirrors the API's QC_PHOTOS_MAX
 * (apps/api/src/modules/goods-receipts/goods-receipts.schema.ts,
 * docs/openapi.yaml QualityCheckCreate `photoUploadIds.maxItems`): a contract
 * limit, not a business threshold. The server refuses a sixth with 422.
 */
export const QC_PHOTOS_MAX = 5;

export type QcPhotoStatus =
  | { kind: 'uploading'; pct: number }
  | { kind: 'uploaded'; uploadId: string }
  | { kind: 'failed'; error: CropImageErrorKind };

export interface QcPhoto {
  /** Identifies the thumbnail on this screen only; never sent. */
  localId: string;
  /** The picked file, kept so Retry re-sends the same photo. */
  file: PickedCropImage;
  status: QcPhotoStatus;
}

export interface QcPhotosState {
  photos: readonly QcPhoto[];
  /** Why the last pick was refused before any upload started, or null. */
  pickError: CropImageErrorKind | null;
}

export type QcPhotosEvent =
  | { type: 'added'; localId: string; file: PickedCropImage }
  | { type: 'progress'; localId: string; pct: number }
  | { type: 'uploaded'; localId: string; uploadId: string }
  | { type: 'failed'; localId: string; error: CropImageErrorKind }
  | { type: 'retried'; localId: string }
  | { type: 'removed'; localId: string }
  | { type: 'pickRejected'; error: CropImageErrorKind };

export const initialQcPhotosState: QcPhotosState = { photos: [], pickError: null };

function update(state: QcPhotosState, localId: string, fn: (photo: QcPhoto) => QcPhoto): QcPhotosState {
  return { ...state, photos: state.photos.map((p) => (p.localId === localId ? fn(p) : p)) };
}

export function qcPhotosReducer(state: QcPhotosState, event: QcPhotosEvent): QcPhotosState {
  switch (event.type) {
    case 'added':
      // Never past the limit, and never the same thumbnail twice.
      if (!canAddQcPhoto(state) || state.photos.some((p) => p.localId === event.localId)) return state;
      return {
        photos: [...state.photos, { localId: event.localId, file: event.file, status: { kind: 'uploading', pct: 0 } }],
        pickError: null,
      };
    case 'progress':
      return update(state, event.localId, (p) =>
        p.status.kind === 'uploading' ? { ...p, status: { kind: 'uploading', pct: Math.max(0, Math.min(100, Math.round(event.pct))) } } : p,
      );
    case 'uploaded':
      return update(state, event.localId, (p) => (p.status.kind === 'uploading' ? { ...p, status: { kind: 'uploaded', uploadId: event.uploadId } } : p));
    case 'failed':
      return update(state, event.localId, (p) => (p.status.kind === 'uploading' ? { ...p, status: { kind: 'failed', error: event.error } } : p));
    case 'retried':
      return update(state, event.localId, (p) => (p.status.kind === 'failed' ? { ...p, status: { kind: 'uploading', pct: 0 } } : p));
    case 'removed':
      // An upload in flight is not removable: its answer would land on nothing.
      return {
        ...state,
        photos: state.photos.filter((p) => p.localId !== event.localId || p.status.kind === 'uploading'),
      };
    case 'pickRejected':
      return { ...state, pickError: event.error };
  }
}

/** True while another photo may be added (the "Add Photo" box). */
export function canAddQcPhoto(state: QcPhotosState): boolean {
  return state.photos.length < QC_PHOTOS_MAX;
}

export function isQcPhotoUploading(state: QcPhotosState): boolean {
  return state.photos.some((p) => p.status.kind === 'uploading');
}

/**
 * What stops the wizard moving on: an upload still running, or one that failed
 * and is neither retried nor removed. Moving on would otherwise send fewer
 * photos than the admin sees.
 */
export function qcPhotosBlocker(state: QcPhotosState): 'uploading' | 'failed' | null {
  if (isQcPhotoUploading(state)) return 'uploading';
  if (state.photos.some((p) => p.status.kind === 'failed')) return 'failed';
  return null;
}

/** The upload ids of the finished photos, in the order they were added. */
export function qcPhotoUploadIds(state: QcPhotosState): string[] {
  return state.photos.flatMap((p) => (p.status.kind === 'uploaded' ? [p.status.uploadId] : []));
}

/**
 * The quality check body with its photos: `photoUploadIds` only when there is
 * at least one, so a check without photos sends exactly the body it sent
 * before. Never more than the limit.
 */
export function withQcPhotos(body: QualityCheckCreate, uploadIds: readonly string[]): QualityCheckCreate {
  if (uploadIds.length > QC_PHOTOS_MAX) throw new RangeError(`at most ${QC_PHOTOS_MAX} quality check photos`);
  return uploadIds.length === 0 ? body : { ...body, photoUploadIds: [...uploadIds] };
}

/**
 * The photo URLs of a quality check answer that may be drawn. The API answers
 * signed read URLs (BR-314); anything that is not an http(s) URL (a storage key
 * from an older server, say) is dropped rather than handed to <Image> as if it
 * were one.
 */
export function displayableQcPhotoUrls(photos: readonly string[] | null | undefined): string[] {
  return (photos ?? []).filter((p) => /^https?:\/\/\S+$/i.test(p));
}

export function pickQcPhoto(): Promise<PickCropImageOutcome> {
  return pickCropImage();
}

/** Signs and PUTs a picked photo as QC_PHOTO. Never throws: a failure comes back classified. */
export function uploadQcPhoto(file: PickedCropImage, onProgress?: (pct: number) => void): Promise<UploadCropImageOutcome> {
  return uploadPickedImageAs('QC_PHOTO', file, onProgress);
}

/**
 * Pick, then upload, one photo, reporting each step as a reducer event. Never
 * throws. `nextId` names the new thumbnail. Does nothing when the limit is
 * reached (the box is hidden then; this is the guard behind it).
 */
export async function addQcPhoto(
  state: QcPhotosState,
  dispatch: (event: QcPhotosEvent) => void,
  nextId: () => string,
  deps: { pick: () => Promise<PickCropImageOutcome>; upload: typeof uploadQcPhoto } = { pick: pickQcPhoto, upload: uploadQcPhoto },
): Promise<void> {
  if (!canAddQcPhoto(state)) return;
  const picked = await deps.pick();
  if (picked.kind === 'wrongType' || picked.kind === 'failed') {
    dispatch({ type: 'pickRejected', error: picked.kind });
    return;
  }
  if (picked.kind !== 'picked') return;
  const localId = nextId();
  dispatch({ type: 'added', localId, file: picked.file });
  await sendQcPhoto(localId, picked.file, dispatch, deps.upload);
}

/** Uploads (or re-uploads) one photo already on screen. Never throws. */
export async function sendQcPhoto(
  localId: string,
  file: PickedCropImage,
  dispatch: (event: QcPhotosEvent) => void,
  upload: typeof uploadQcPhoto = uploadQcPhoto,
): Promise<void> {
  const out = await upload(file, (pct) => dispatch({ type: 'progress', localId, pct }));
  if (out.kind === 'uploaded') dispatch({ type: 'uploaded', localId, uploadId: out.uploadId });
  else dispatch({ type: 'failed', localId, error: out.error });
}
