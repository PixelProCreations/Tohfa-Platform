/**
 * BR-269: the photos of a learning article, pure parts. A cover (one) and up to
 * six more, JPG / PNG / WebP, uploaded as ARTICLE_IMAGE through the same signed
 * upload pipeline as the crop image (BR-263), and the exact
 * `coverImageUploadId` / `imageUploadIds` values Save sends.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UPLOAD_MAX_BYTES } from '@tohfa/shared-types';
import { ApiError } from '../../../shell/api/client';

const signedUploadMocks = vi.hoisted(() => ({ uploadSignedFile: vi.fn() }));
vi.mock('../../../shell/uploads/signedUpload', () => signedUploadMocks);

import type { PickedCropImage } from '../screens/produce/cropImageUpload';
import {
  ARTICLE_EXTRA_IMAGES_MAX,
  articleGalleryReducer,
  galleryHasFailed,
  galleryIsBusy,
  galleryIsFull,
  gallerySaveField,
  galleryThumbUri,
  initialArticleGalleryState,
  isArticleImageUploadIdRejected,
  uploadArticleImage,
  type ArticleGalleryState,
} from '../screens/community/articleImageUpload';

const FILE: PickedCropImage = { uri: 'file:///cache/field.jpg', name: 'field.jpg', contentType: 'image/jpeg', sizeBytes: 3 };

function problem(status: number, code: string, errors?: Record<string, string[]>): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status, code: code as never, ...(errors === undefined ? {} : { errors }) });
}

function run(state: ArticleGalleryState, ...events: Parameters<typeof articleGalleryReducer>[1][]): ArticleGalleryState {
  return events.reduce(articleGalleryReducer, state);
}

/** n photos added and uploaded, keys k0..k(n-1), upload ids up0..up(n-1). */
function uploaded(n: number, from: ArticleGalleryState = initialArticleGalleryState(undefined)): ArticleGalleryState {
  let s = from;
  for (let i = 0; i < n; i++) {
    s = run(s, { type: 'added', key: `k${i}`, file: FILE }, { type: 'succeeded', key: `k${i}`, uploadId: `up${i}` });
  }
  return s;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer })));
  signedUploadMocks.uploadSignedFile.mockResolvedValue({ id: 'up-new' });
});

describe('BR-269: uploading an article photo', () => {
  it('BR-269: signs and PUTs the photo as ARTICLE_IMAGE (not CROP_IMAGE) and returns its upload id', async () => {
    const progress = vi.fn();
    const out = await uploadArticleImage(FILE, progress);
    expect(out).toEqual({ kind: 'uploaded', uploadId: 'up-new' });
    const [input, options] = signedUploadMocks.uploadSignedFile.mock.calls[0]!;
    expect(input).toMatchObject({ purpose: 'ARTICLE_IMAGE', contentType: 'image/jpeg', sizeBytes: 3, fileName: 'field.jpg' });
    (options as { onProgress: (p: number) => void }).onProgress(40);
    expect(progress).toHaveBeenCalledWith(40);
  });

  it('BR-269: a photo over the shared UPLOAD_MAX_BYTES is "too large" before it is read or signed', async () => {
    const out = await uploadArticleImage({ ...FILE, sizeBytes: UPLOAD_MAX_BYTES + 1 });
    expect(out).toEqual({ kind: 'error', error: 'tooLarge' });
    expect(fetch).not.toHaveBeenCalled();
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
  });

  it('BR-269: a failed sign / PUT is classified like the crop image (422 on contentType = wrong type)', async () => {
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(problem(422, 'VALIDATION_FAILED', { 'body.contentType': ['bad'] }));
    expect(await uploadArticleImage(FILE)).toEqual({ kind: 'error', error: 'wrongType' });
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(new Error('socket hang up'));
    expect(await uploadArticleImage(FILE)).toEqual({ kind: 'error', error: 'failed' });
  });

  it('BR-269: a 422 on coverImageUploadId or any imageUploadIds entry is recognised as "upload the photos again"', () => {
    expect(isArticleImageUploadIdRejected(problem(422, 'VALIDATION_FAILED', { 'body.coverImageUploadId': ['x'] }))).toBe(true);
    expect(isArticleImageUploadIdRejected(problem(422, 'VALIDATION_FAILED', { 'body.imageUploadIds.2': ['x'] }))).toBe(true);
    expect(isArticleImageUploadIdRejected(problem(422, 'VALIDATION_FAILED', { 'body.title': ['x'] }))).toBe(false);
    expect(isArticleImageUploadIdRejected(new Error('x'))).toBe(false);
  });
});

describe('BR-269: the extra photos (gallery) state', () => {
  it('BR-269: the limit is six extra photos (the contract maxItems)', () => {
    expect(ARTICLE_EXTRA_IMAGES_MAX).toBe(6);
  });

  it('BR-269: an edit starts from the stored photos in sortOrder; a create starts empty', () => {
    expect(initialArticleGalleryState(undefined).items).toEqual([]);
    const s = initialArticleGalleryState([
      { id: 'img-b', url: 'https://s/b.jpg', sortOrder: 2 },
      { id: 'img-a', url: 'https://s/a.jpg', sortOrder: 1 },
    ]);
    expect(s.items.map((i) => galleryThumbUri(i))).toEqual(['https://s/a.jpg', 'https://s/b.jpg']);
    expect(s.initialIds).toEqual(['img-a', 'img-b']);
  });

  it('BR-269: a seventh photo is refused with the limit notice and never becomes an item', () => {
    const six = uploaded(6);
    expect(galleryIsFull(six)).toBe(true);
    const seven = run(six, { type: 'added', key: 'k6', file: FILE });
    expect(seven.items).toHaveLength(6);
    expect(seven.notice).toBe('limit');
  });

  it('BR-269: a failed upload keeps its slot with the file, so Retry re-sends it; Remove frees the slot', () => {
    let s = run(initialArticleGalleryState(undefined), { type: 'added', key: 'k0', file: FILE }, { type: 'failed', key: 'k0', error: 'failed' });
    expect(galleryHasFailed(s)).toBe(true);
    expect(s.items[0]).toMatchObject({ kind: 'failed', error: 'failed', file: FILE });
    s = run(s, { type: 'retried', key: 'k0' });
    expect(s.items[0]).toMatchObject({ kind: 'uploading', pct: 0 });
    expect(galleryIsBusy(s)).toBe(true);
    s = run(s, { type: 'failed', key: 'k0', error: 'failed' }, { type: 'removed', key: 'k0' });
    expect(s.items).toEqual([]);
    expect(galleryHasFailed(s)).toBe(false);
  });

  it('BR-269: create sends the uploaded ids in order, and nothing at all when there are none', () => {
    expect(gallerySaveField(initialArticleGalleryState(undefined), false)).toBeUndefined();
    expect(gallerySaveField(uploaded(3), false)).toEqual(['up0', 'up1', 'up2']);
  });

  it('BR-269: an edit that did not change the photos sends no imageUploadIds (omitted = unchanged)', () => {
    const s = initialArticleGalleryState([{ id: 'img-a', url: 'https://s/a.jpg', sortOrder: 1 }]);
    expect(gallerySaveField(s, true)).toBeUndefined();
  });

  it('BR-269: an edit that removes every photo sends [] (clears); adding one sends the whole ordered set', () => {
    const start = initialArticleGalleryState([{ id: 'img-a', url: 'https://s/a.jpg', sortOrder: 1 }]);
    const key = start.items[0]!.key;
    expect(gallerySaveField(run(start, { type: 'removed', key }), true)).toEqual([]);
    expect(gallerySaveField(uploaded(1, start), true)).toEqual(['img-a', 'up0']);
  });

  it('BR-269: a removal while the photo is still uploading is ignored (its upload id would be lost mid-flight)', () => {
    const s = run(initialArticleGalleryState(undefined), { type: 'added', key: 'k0', file: FILE }, { type: 'removed', key: 'k0' });
    expect(s.items).toHaveLength(1);
  });

  it('BR-269: progress is clamped to 0..100 and only touches its own item', () => {
    let s = run(initialArticleGalleryState(undefined), { type: 'added', key: 'k0', file: FILE }, { type: 'added', key: 'k1', file: FILE });
    s = run(s, { type: 'progress', key: 'k1', pct: 140 });
    expect(s.items.map((i) => (i.kind === 'uploading' ? i.pct : -1))).toEqual([0, 100]);
  });
});
