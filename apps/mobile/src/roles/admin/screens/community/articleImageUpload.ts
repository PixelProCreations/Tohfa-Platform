/**
 * BR-269: a learning article's photos, everything that is not drawing.
 *
 * An article has one optional cover and up to six more photos. Both are picked,
 * checked (JPEG / PNG / WebP, the shared UPLOAD_MAX_BYTES) and uploaded through
 * the exact pipeline the crop image uses (../produce/cropImageUpload.ts), only
 * under the ARTICLE_IMAGE purpose, which the server gates on
 * `learning.admin.manage`.
 *
 * The cover reuses the crop image's single-image state as is (useCropImage with
 * uploadArticleImage): its save value already has the PATCH semantics the
 * contract gives `coverImageUploadId` (omitted = unchanged, null = clear, id =
 * set). The extra photos are a list, so they get the small keyed reducer below,
 * whose gallerySaveField() gives the exact `imageUploadIds` Save sends.
 *
 * ASSUMPTION about the server contract (flagged in the hand-off): the `id` of
 * each entry of an article's `images` is the upload id that put it there, so an
 * edit that keeps a stored photo sends that same id back in `imageUploadIds`.
 */
import { ApiError } from '../../../../shell/api/client';
import {
  uploadPickedImageAs,
  type CropImageErrorKind,
  type PickedCropImage,
  type UploadCropImageOutcome,
} from '../produce/cropImageUpload';
import type { LearningArticleImageDto } from '../../api/learning';

/**
 * The most extra photos an article holds: `maxItems` of `imageUploadIds` in the
 * request schema. A contract bound like the 200-character title, not a
 * business threshold, so it is not read from system_config.
 */
export const ARTICLE_EXTRA_IMAGES_MAX = 6;

/** Signs and PUTs one picked photo as ARTICLE_IMAGE. Never throws: a failure comes back classified. */
export function uploadArticleImage(file: PickedCropImage, onProgress?: (pct: number) => void): Promise<UploadCropImageOutcome> {
  return uploadPickedImageAs('ARTICLE_IMAGE', file, onProgress);
}

/**
 * True when POST / PATCH /admin/learning/articles refused a photo's upload id
 * (422 on `body.coverImageUploadId` or any `body.imageUploadIds.N`: unknown, not
 * this admin's, already used, or not an ARTICLE_IMAGE), so the screen can say
 * "upload the photos again" instead of a generic validation error.
 */
export function isArticleImageUploadIdRejected(err: unknown): boolean {
  if (!(err instanceof ApiError) || !err.is('VALIDATION_FAILED')) return false;
  return Object.keys(err.fieldErrors).some((k) => k === 'coverImageUploadId' || k.startsWith('imageUploadIds'));
}

// ---------------------------------------------------------------------------
// The extra photos
// ---------------------------------------------------------------------------

export type ArticleGalleryItem =
  /** A photo the article already had; `uploadId` is its `images[].id` (see the assumption above). */
  | { key: string; kind: 'existing'; uploadId: string; url: string }
  | { key: string; kind: 'uploading'; localUri: string; pct: number; file: PickedCropImage }
  | { key: string; kind: 'ready'; localUri: string; uploadId: string }
  /** Keeps its slot and its file, so Retry can re-send it; Remove frees the slot. */
  | { key: string; kind: 'failed'; localUri: string; error: CropImageErrorKind; file: PickedCropImage };

/** A pick that never became an item: not an image we can sign, the picker failed, or the six are taken. */
export type ArticleGalleryNotice = 'wrongType' | 'failed' | 'limit';

export interface ArticleGalleryState {
  items: ArticleGalleryItem[];
  /** The ids the article had when the form opened, in order; [] on create. */
  initialIds: string[];
  notice: ArticleGalleryNotice | null;
}

export type ArticleGalleryEvent =
  | { type: 'added'; key: string; file: PickedCropImage }
  | { type: 'progress'; key: string; pct: number }
  | { type: 'succeeded'; key: string; uploadId: string }
  | { type: 'failed'; key: string; error: CropImageErrorKind }
  | { type: 'retried'; key: string }
  | { type: 'removed'; key: string }
  | { type: 'pickRejected'; error: 'wrongType' | 'failed' };

/** Empty for a new article; else the stored photos in `sortOrder`. */
export function initialArticleGalleryState(images: readonly LearningArticleImageDto[] | null | undefined): ArticleGalleryState {
  const sorted = [...(images ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
  return {
    items: sorted.map((img) => ({ key: `existing-${img.id}`, kind: 'existing', uploadId: img.id, url: img.url })),
    initialIds: sorted.map((img) => img.id),
    notice: null,
  };
}

function mapItem(state: ArticleGalleryState, key: string, fn: (item: ArticleGalleryItem) => ArticleGalleryItem): ArticleGalleryState {
  return { ...state, items: state.items.map((item) => (item.key === key ? fn(item) : item)) };
}

export function articleGalleryReducer(state: ArticleGalleryState, event: ArticleGalleryEvent): ArticleGalleryState {
  switch (event.type) {
    case 'added':
      if (galleryIsFull(state)) return { ...state, notice: 'limit' };
      return {
        ...state,
        notice: null,
        items: [...state.items, { key: event.key, kind: 'uploading', localUri: event.file.uri, pct: 0, file: event.file }],
      };
    case 'progress':
      return mapItem(state, event.key, (item) =>
        item.kind === 'uploading' ? { ...item, pct: Math.max(0, Math.min(100, Math.round(event.pct))) } : item,
      );
    case 'succeeded':
      return mapItem(state, event.key, (item) =>
        item.kind === 'uploading' ? { key: item.key, kind: 'ready', localUri: item.localUri, uploadId: event.uploadId } : item,
      );
    case 'failed':
      return mapItem(state, event.key, (item) =>
        item.kind === 'uploading'
          ? { key: item.key, kind: 'failed', localUri: item.localUri, error: event.error, file: item.file }
          : item,
      );
    case 'retried':
      return mapItem(state, event.key, (item) =>
        item.kind === 'failed' ? { key: item.key, kind: 'uploading', localUri: item.localUri, pct: 0, file: item.file } : item,
      );
    case 'removed': {
      // Not while uploading: the upload would land with nowhere to put its id.
      const target = state.items.find((item) => item.key === event.key);
      if (target === undefined || target.kind === 'uploading') return state;
      return { ...state, notice: null, items: state.items.filter((item) => item.key !== event.key) };
    }
    case 'pickRejected':
      return { ...state, notice: event.error };
  }
}

/** A failed photo still holds its slot until it is retried or removed. */
export function galleryIsFull(state: ArticleGalleryState): boolean {
  return state.items.length >= ARTICLE_EXTRA_IMAGES_MAX;
}

export function galleryIsBusy(state: ArticleGalleryState): boolean {
  return state.items.some((item) => item.kind === 'uploading');
}

export function galleryHasFailed(state: ArticleGalleryState): boolean {
  return state.items.some((item) => item.kind === 'failed');
}

/** What a thumbnail shows: the signed URL of a stored photo, else the local file. */
export function galleryThumbUri(item: ArticleGalleryItem): string {
  return item.kind === 'existing' ? item.url : item.localUri;
}

/**
 * The `imageUploadIds` Save sends, by the API contract:
 *   - undefined: leave it out (a create without photos, or an edit whose photos
 *     are exactly the stored ones in the stored order);
 *   - an array:  the complete ordered set (an edit's `[]` clears them).
 * Only stored and uploaded photos count; the screen blocks Save while a photo
 * is uploading or failed, so none is dropped silently.
 */
export function gallerySaveField(state: ArticleGalleryState, isEdit: boolean): string[] | undefined {
  const ids = state.items.flatMap((item) => (item.kind === 'existing' || item.kind === 'ready' ? [item.uploadId] : []));
  if (!isEdit) return ids.length === 0 ? undefined : ids;
  const unchanged = ids.length === state.initialIds.length && ids.every((id, i) => id === state.initialIds[i]);
  return unchanged ? undefined : ids;
}
