/**
 * Uploads in Community & Knowledge, everything that is not drawing or HTTP: a learning article's
 * cover and up to six extra photos (BR-269, purpose ARTICLE_IMAGE) and a group post's photo / PDF
 * (purpose GROUP_POST_MEDIA). Pure (no Angular); covered by test/community-uploads.logic.test.ts.
 *
 * Ported from the Super Admin mobile modules (origin/Dev: apps/mobile/src/roles/admin/screens/
 * community/articleImageUpload.ts + adminGroupMedia.ts, screens/produce/cropImageUpload.ts and
 * shell/uploads/signedUpload.ts), adapted to the browser: a pick is a `File` plus an object URL
 * (`localUri`, from URL.createObjectURL) for the thumbnail. The view owns creating and revoking
 * those URLs; `droppedLocalUris` says which ones a state change released.
 *
 * Flow for every upload (CommunityService): checkImageFile / checkGroupMediaFile -> signUploadBody
 * -> POST /v1/uploads/sign -> PUT the file to the signed target -> send the target `id` to the
 * parent write (coverImageUploadId, imageUploadIds, mediaUploadId).
 */
import type { CommunityUploadPurpose, LearningArticleImageDto, SignUploadRequest } from './community.types';

/**
 * The largest file POST /uploads/sign will sign (25 MiB). Mirrors UPLOAD_MAX_BYTES of origin/Dev
 * packages/shared-types/src/uploads.ts (not yet on this branch's shared-types, which this module may
 * not edit) and the `sizeBytes.maximum` of SignUploadRequest in docs/openapi.yaml. A contract bound,
 * not a business threshold. The server stays the authority (422 on body.sizeBytes).
 */
export const UPLOAD_MAX_BYTES = 26_214_400;

/** The most extra photos an article holds: `maxItems` of `imageUploadIds`. A contract bound. */
export const ARTICLE_EXTRA_IMAGES_MAX = 6;

/** Mobile adminGroupMedia ADMIN_GROUP_MEDIA_MAX_BYTES: a group post's photo / PDF. */
export const GROUP_MEDIA_MAX_BYTES = 10 * 1024 * 1024;

/** The only image types the server signs for ARTICLE_IMAGE (the contract's allow-list). */
export type ImageContentType = 'image/jpeg' | 'image/png' | 'image/webp';
export type GroupMediaContentType = ImageContentType | 'application/pdf';

/** Which of three messages a failed pick / sign / PUT gets. */
export type UploadErrorKind = 'tooLarge' | 'wrongType' | 'failed';

/** The `<input type="file" accept>` values of the two pickers. */
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp';
export const GROUP_MEDIA_ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

const IMAGE_BY_MIME: Readonly<Record<string, ImageContentType>> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/png': 'image/png',
  'image/webp': 'image/webp',
};

const IMAGE_BY_EXTENSION: Readonly<Record<string, ImageContentType>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/**
 * The image type to sign for, or undefined when the file is not one of the three. The browser's
 * mime wins; the extension is only a fallback when it gives none (a .jpg the browser calls
 * image/heic is a renamed HEIC photo, and the server would refuse it).
 */
export function imageContentTypeFor(name: string, mime: string | null | undefined): ImageContentType | undefined {
  if (typeof mime === 'string' && mime.trim() !== '') return IMAGE_BY_MIME[mime.trim().toLowerCase()];
  return IMAGE_BY_EXTENSION[extensionOf(name)];
}

/**
 * A group post's media type. Mobile's picker only offers images and PDFs and defaults an unknown
 * one to JPEG; a browser file input cannot be trusted to filter, so here anything that is not a
 * photo or a PDF is refused (undefined) rather than signed under a guessed type.
 */
export function groupMediaContentTypeFor(name: string, mime: string | null | undefined): GroupMediaContentType | undefined {
  const m = typeof mime === 'string' ? mime.trim().toLowerCase() : '';
  if (m === 'application/pdf' || (m === '' && extensionOf(name) === 'pdf')) return 'application/pdf';
  return imageContentTypeFor(name, mime);
}

/** Mobile isAdminGroupImageMimeType: a photo is drawn inline, anything else as an attachment. */
export function isGroupMediaImage(mimeType: string): boolean {
  return mimeType.startsWith('image/');
}

export type FileCheck<T extends string> = { ok: true; contentType: T } | { ok: false; error: UploadErrorKind };

/** An ARTICLE_IMAGE pick: wrong type, then empty / over the shared sign limit. */
export function checkImageFile(file: Pick<File, 'name' | 'type' | 'size'>): FileCheck<ImageContentType> {
  const contentType = imageContentTypeFor(file.name, file.type);
  if (contentType === undefined) return { ok: false, error: 'wrongType' };
  if (file.size <= 0) return { ok: false, error: 'failed' };
  if (file.size > UPLOAD_MAX_BYTES) return { ok: false, error: 'tooLarge' };
  return { ok: true, contentType };
}

/** A GROUP_POST_MEDIA pick: photo or PDF, 10 MiB at most. */
export function checkGroupMediaFile(file: Pick<File, 'name' | 'type' | 'size'>): FileCheck<GroupMediaContentType> {
  const contentType = groupMediaContentTypeFor(file.name, file.type);
  if (contentType === undefined) return { ok: false, error: 'wrongType' };
  if (file.size <= 0) return { ok: false, error: 'failed' };
  if (file.size > GROUP_MEDIA_MAX_BYTES) return { ok: false, error: 'tooLarge' };
  return { ok: true, contentType };
}

/**
 * The POST /uploads/sign body for `file` under `purpose` (mobile signUpload: fileName cut to 200),
 * or null when the purpose cannot sign this file, so nothing is sent.
 */
export function signUploadBody(purpose: CommunityUploadPurpose, file: Pick<File, 'name' | 'type' | 'size'>): SignUploadRequest | null {
  const check = purpose === 'ARTICLE_IMAGE' ? checkImageFile(file) : checkGroupMediaFile(file);
  if (!check.ok) return null;
  const body: SignUploadRequest = { purpose, contentType: check.contentType, sizeBytes: file.size };
  if (file.name !== '') body.fileName = file.name.slice(0, 200);
  return body;
}

/** An upload progress event as a whole 0-100 percentage. */
export function uploadProgressPct(loaded: number, total: number | undefined): number {
  if (total === undefined || !(total > 0)) return 0;
  return Math.max(0, Math.min(100, Math.round((loaded / total) * 100)));
}

// ─── Error classification ───────────────────────────────────────────────────

interface ProblemLike {
  code?: unknown;
  status?: unknown;
  errors?: unknown;
}

function problemOf(err: unknown): ProblemLike | undefined {
  const p = (err as { problem?: unknown } | null | undefined)?.problem;
  return typeof p === 'object' && p !== null ? (p as ProblemLike) : undefined;
}

/**
 * The field names of a problem's `errors`, with the `body.` / `query.` / `params.` prefix stripped
 * (mobile ApiError.fieldErrors).
 */
export function problemFieldNames(err: unknown): string[] {
  const errors = problemOf(err)?.errors;
  if (typeof errors !== 'object' || errors === null) return [];
  return Object.keys(errors).map((k) => k.replace(/^(body|query|params)\./, ''));
}

/**
 * Which message a failed sign / PUT gets (mobile classifyCropImageError). Reads the ApiError the
 * auth interceptor throws for problem+json (`err.problem`) and, for the PUT to storage that is not
 * problem+json, an HttpErrorResponse's `status`.
 */
export function classifyUploadError(err: unknown): UploadErrorKind {
  const problem = problemOf(err);
  const status = problem?.status ?? (err as { status?: unknown } | null | undefined)?.status;
  if (status === 413 || problem?.code === 'PAYLOAD_TOO_LARGE') return 'tooLarge';
  if (problem?.code === 'VALIDATION_FAILED') {
    const fields = problemFieldNames(err);
    if (fields.includes('sizeBytes')) return 'tooLarge';
    if (fields.includes('contentType')) return 'wrongType';
  }
  return 'failed';
}

/**
 * True when POST / PATCH /admin/learning/articles refused a photo upload id (422 on
 * `coverImageUploadId` or any `imageUploadIds.N`), so the screen can say "upload the photos again".
 */
export function isArticleImageUploadIdRejected(err: unknown): boolean {
  if (problemOf(err)?.code !== 'VALIDATION_FAILED') return false;
  return problemFieldNames(err).some((k) => k === 'coverImageUploadId' || k.startsWith('imageUploadIds'));
}

// ─── The cover: single-image state (mobile cropImageUpload.ts) ──────────────

/** A state the control rests in: no image, the stored image, or a new upload ready to save. */
export type StableImageState =
  | { kind: 'empty' }
  | { kind: 'existing'; remoteUrl: string }
  | { kind: 'ready'; localUri: string; uploadId: string };

export type SingleImageState =
  | StableImageState
  | { kind: 'uploading'; localUri: string; pct: number; file: File; previous: StableImageState }
  /** `previous` is what was shown before; `file` is set when Retry can re-send it. */
  | { kind: 'error'; error: UploadErrorKind; previous: StableImageState; file?: File };

export type SingleImageEvent =
  | { type: 'uploadStarted'; file: File; localUri: string }
  | { type: 'progress'; pct: number }
  | { type: 'uploadSucceeded'; uploadId: string }
  | { type: 'uploadFailed'; error: UploadErrorKind }
  | { type: 'pickRejected'; error: UploadErrorKind }
  | { type: 'removed' };

/** Empty for a new article (or one without a cover), else its signed cover URL. */
export function initialCropImageState(imageUrl: string | null | undefined): SingleImageState {
  return typeof imageUrl === 'string' && imageUrl !== '' ? { kind: 'existing', remoteUrl: imageUrl } : { kind: 'empty' };
}

function stableOf(state: SingleImageState): StableImageState {
  return state.kind === 'uploading' || state.kind === 'error' ? state.previous : state;
}

function clampPct(pct: number): number {
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export function cropImageReducer(state: SingleImageState, event: SingleImageEvent): SingleImageState {
  switch (event.type) {
    case 'uploadStarted':
      return { kind: 'uploading', localUri: event.localUri, pct: 0, file: event.file, previous: stableOf(state) };
    case 'progress':
      return state.kind === 'uploading' ? { ...state, pct: clampPct(event.pct) } : state;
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

export function isCropImageUploading(state: SingleImageState): boolean {
  return state.kind === 'uploading';
}

/** What the thumbnail shows: the local file while / after uploading, the stored URL, else nothing. */
export function previewUriOf(state: SingleImageState): string | undefined {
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
 * The `coverImageUploadId` Save sends: undefined = leave it out (unchanged, or a create without a
 * cover); an id = set / replace; null = the article had a cover on open and it was removed (PATCH
 * only). While uploading it is undefined and the screen keeps Save disabled.
 */
export function cropImageSaveField(state: SingleImageState, hadImageOnOpen: boolean): string | null | undefined {
  if (state.kind === 'uploading') return undefined;
  const stable = stableOf(state);
  if (stable.kind === 'ready') return stable.uploadId;
  if (stable.kind === 'existing') return undefined;
  return hadImageOnOpen ? null : undefined;
}

// ─── The extra photos: gallery reducer (mobile articleImageUpload.ts) ───────

export type ArticleGalleryItem =
  /** A photo the article already had; `uploadId` is its `images[].id` (mobile's flagged assumption). */
  | { key: string; kind: 'existing'; uploadId: string; url: string }
  | { key: string; kind: 'uploading'; localUri: string; pct: number; file: File }
  | { key: string; kind: 'ready'; localUri: string; uploadId: string }
  /** Keeps its slot and its file so Retry can re-send it; Remove frees the slot. */
  | { key: string; kind: 'failed'; localUri: string; error: UploadErrorKind; file: File };

/** A pick that never became an item: not an image we can sign, the pick failed, or six are taken. */
export type ArticleGalleryNotice = 'wrongType' | 'tooLarge' | 'failed' | 'limit';

export interface ArticleGalleryState {
  items: ArticleGalleryItem[];
  /** The ids the article had on open, in order; [] on create. */
  initialIds: string[];
  notice: ArticleGalleryNotice | null;
}

export type ArticleGalleryEvent =
  | { type: 'added'; key: string; file: File; localUri: string }
  | { type: 'progress'; key: string; pct: number }
  | { type: 'succeeded'; key: string; uploadId: string }
  | { type: 'failed'; key: string; error: UploadErrorKind }
  | { type: 'retried'; key: string }
  | { type: 'removed'; key: string }
  | { type: 'pickRejected'; error: UploadErrorKind };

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
        items: [...state.items, { key: event.key, kind: 'uploading', localUri: event.localUri, pct: 0, file: event.file }],
      };
    case 'progress':
      return mapItem(state, event.key, (item) => (item.kind === 'uploading' ? { ...item, pct: clampPct(event.pct) } : item));
    case 'succeeded':
      return mapItem(state, event.key, (item) =>
        item.kind === 'uploading' ? { key: item.key, kind: 'ready', localUri: item.localUri, uploadId: event.uploadId } : item,
      );
    case 'failed':
      return mapItem(state, event.key, (item) =>
        item.kind === 'uploading' ? { key: item.key, kind: 'failed', localUri: item.localUri, error: event.error, file: item.file } : item,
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

/** A failed photo still holds its slot until retried or removed. */
export function galleryIsFull(state: ArticleGalleryState): boolean {
  return state.items.length >= ARTICLE_EXTRA_IMAGES_MAX;
}

export function galleryIsBusy(state: ArticleGalleryState): boolean {
  return state.items.some((item) => item.kind === 'uploading');
}

export function galleryHasFailed(state: ArticleGalleryState): boolean {
  return state.items.some((item) => item.kind === 'failed');
}

/** What a thumbnail shows: the signed URL of a stored photo, else the local object URL. */
export function galleryThumbUri(item: ArticleGalleryItem): string {
  return item.kind === 'existing' ? item.url : item.localUri;
}

/**
 * The `imageUploadIds` Save sends: undefined = leave it out (a create without photos, or an edit
 * whose photos are exactly the stored ones in order); an array = the complete ordered set (an
 * edit's [] clears them). Only stored and uploaded photos count; Save is blocked while one is
 * uploading or failed.
 */
export function gallerySaveField(state: ArticleGalleryState, isEdit: boolean): string[] | undefined {
  const ids = state.items.flatMap((item) => (item.kind === 'existing' || item.kind === 'ready' ? [item.uploadId] : []));
  if (!isEdit) return ids.length === 0 ? undefined : ids;
  const unchanged = ids.length === state.initialIds.length && ids.every((id, i) => id === state.initialIds[i]);
  return unchanged ? undefined : ids;
}

function localUris(state: ArticleGalleryState): string[] {
  return state.items.flatMap((item) => (item.kind === 'existing' ? [] : [item.localUri]));
}

/** The object URLs `prev` held that `next` no longer does; the view revokes them (URL.revokeObjectURL). */
export function droppedLocalUris(prev: ArticleGalleryState, next: ArticleGalleryState): string[] {
  const kept = new Set(localUris(next));
  return localUris(prev).filter((uri) => !kept.has(uri));
}
