/**
 * Community & Knowledge uploads: an article's cover and extra photos (BR-269, ARTICLE_IMAGE) and a
 * group post's photo / PDF (GROUP_POST_MEDIA). Run with `npm run test:unit`.
 *
 * Ported from the Super Admin mobile modules (origin/Dev: apps/mobile/src/roles/admin/screens/
 * community/articleImageUpload.ts + adminGroupMedia.ts, screens/produce/cropImageUpload.ts and
 * shell/uploads/signedUpload.ts) and adapted to a browser `File`: the state machines, the save-value
 * semantics, the content-type allow-lists, the size bounds and the error classification are the same.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ARTICLE_EXTRA_IMAGES_MAX,
  GROUP_MEDIA_MAX_BYTES,
  UPLOAD_MAX_BYTES,
  articleGalleryReducer,
  checkGroupMediaFile,
  checkImageFile,
  classifyUploadError,
  cropImageReducer,
  cropImageSaveField,
  droppedLocalUris,
  galleryHasFailed,
  galleryIsBusy,
  galleryIsFull,
  gallerySaveField,
  galleryThumbUri,
  groupMediaContentTypeFor,
  imageContentTypeFor,
  initialArticleGalleryState,
  initialCropImageState,
  isArticleImageUploadIdRejected,
  isCropImageUploading,
  isGroupMediaImage,
  previewUriOf,
  signUploadBody,
  uploadProgressPct,
  type ArticleGalleryState,
} from '../src/app/features/community/community-uploads.logic';

function file(name: string, type: string, size = 10): File {
  const f = new File([new Uint8Array(Math.min(size, 16))], name, { type });
  if (size !== f.size) Object.defineProperty(f, 'size', { value: size });
  return f;
}

/** The ApiError shape auth.interceptor throws: `problem` is the problem+json body. */
function apiError(code: string, errors: Record<string, string[]> = {}, status = 422): unknown {
  return { name: 'ApiError', problem: { type: 'about:blank', title: code, status, code, errors } };
}

describe('content types and size', () => {
  it('the shared sign limit and the contract bounds', () => {
    assert.equal(UPLOAD_MAX_BYTES, 26_214_400);
    assert.equal(ARTICLE_EXTRA_IMAGES_MAX, 6);
    assert.equal(GROUP_MEDIA_MAX_BYTES, 10 * 1024 * 1024);
  });

  it('signs JPEG, PNG and WebP only; the mime wins and the extension is only a fallback', () => {
    assert.equal(imageContentTypeFor('a.jpg', 'image/jpeg'), 'image/jpeg');
    assert.equal(imageContentTypeFor('a.jpg', 'image/pjpeg'), 'image/jpeg');
    assert.equal(imageContentTypeFor('a.png', 'IMAGE/PNG'), 'image/png');
    assert.equal(imageContentTypeFor('a.webp', ''), 'image/webp');
    assert.equal(imageContentTypeFor('a.JPEG', null), 'image/jpeg');
    // A .jpg the browser calls image/heic is a renamed HEIC photo: the server would refuse it.
    assert.equal(imageContentTypeFor('a.jpg', 'image/heic'), undefined);
    assert.equal(imageContentTypeFor('a.gif', 'image/gif'), undefined);
    assert.equal(imageContentTypeFor('noext', ''), undefined);
  });

  it('checks an image file: type first, then the shared size limit', () => {
    assert.deepEqual(checkImageFile(file('a.png', 'image/png', 100)), { ok: true, contentType: 'image/png' });
    assert.deepEqual(checkImageFile(file('a.gif', 'image/gif')), { ok: false, error: 'wrongType' });
    assert.deepEqual(checkImageFile(file('a.png', 'image/png', UPLOAD_MAX_BYTES + 1)), { ok: false, error: 'tooLarge' });
    assert.deepEqual(checkImageFile(file('a.png', 'image/png', 0)), { ok: false, error: 'failed' });
  });

  it('group media: photo or PDF, 10 MiB at most; anything else is refused rather than guessed', () => {
    assert.equal(groupMediaContentTypeFor('a.pdf', 'application/pdf'), 'application/pdf');
    assert.equal(groupMediaContentTypeFor('a.PDF', ''), 'application/pdf');
    assert.equal(groupMediaContentTypeFor('a.webp', 'image/webp'), 'image/webp');
    assert.equal(groupMediaContentTypeFor('a.jpg', 'image/jpeg'), 'image/jpeg');
    assert.equal(groupMediaContentTypeFor('a.docx', 'application/msword'), undefined);
    assert.deepEqual(checkGroupMediaFile(file('a.pdf', 'application/pdf', 100)), { ok: true, contentType: 'application/pdf' });
    assert.deepEqual(checkGroupMediaFile(file('a.pdf', 'application/pdf', GROUP_MEDIA_MAX_BYTES + 1)), { ok: false, error: 'tooLarge' });
    assert.deepEqual(checkGroupMediaFile(file('a.txt', 'text/plain')), { ok: false, error: 'wrongType' });
    assert.equal(isGroupMediaImage('image/png'), true);
    assert.equal(isGroupMediaImage('application/pdf'), false);
  });
});

describe('the sign request', () => {
  it('sends purpose, the detected content type, the real size and the name cut to 200', () => {
    const long = `${'n'.repeat(250)}.png`;
    assert.deepEqual(signUploadBody('ARTICLE_IMAGE', file(long, 'image/png', 1234)), {
      purpose: 'ARTICLE_IMAGE',
      contentType: 'image/png',
      sizeBytes: 1234,
      fileName: 'n'.repeat(200),
    });
    assert.deepEqual(signUploadBody('GROUP_POST_MEDIA', file('r.pdf', 'application/pdf', 99)), {
      purpose: 'GROUP_POST_MEDIA',
      contentType: 'application/pdf',
      sizeBytes: 99,
      fileName: 'r.pdf',
    });
  });

  it('returns null for a file the purpose cannot sign, so nothing is sent', () => {
    assert.equal(signUploadBody('ARTICLE_IMAGE', file('a.pdf', 'application/pdf')), null);
    assert.equal(signUploadBody('ARTICLE_IMAGE', file('a.png', 'image/png', UPLOAD_MAX_BYTES + 1)), null);
    assert.equal(signUploadBody('GROUP_POST_MEDIA', file('a.zip', 'application/zip')), null);
  });

  it('turns progress events into a whole percentage', () => {
    assert.equal(uploadProgressPct(50, 200), 25);
    assert.equal(uploadProgressPct(5, 0), 0);
    assert.equal(uploadProgressPct(300, 200), 100);
    assert.equal(uploadProgressPct(1, undefined), 0);
  });
});

describe('error classification', () => {
  it('a 413 or a 422 on sizeBytes is too large; a 422 on contentType is the wrong type', () => {
    assert.equal(classifyUploadError({ status: 413 }), 'tooLarge');
    assert.equal(classifyUploadError(apiError('PAYLOAD_TOO_LARGE', {}, 413)), 'tooLarge');
    assert.equal(classifyUploadError(apiError('VALIDATION_FAILED', { 'body.sizeBytes': ['too big'] })), 'tooLarge');
    assert.equal(classifyUploadError(apiError('VALIDATION_FAILED', { 'body.contentType': ['no'] })), 'wrongType');
  });

  it('anything else is a plain failure', () => {
    assert.equal(classifyUploadError(apiError('VALIDATION_FAILED', { 'body.fileName': ['x'] })), 'failed');
    assert.equal(classifyUploadError(apiError('FORBIDDEN', {}, 403)), 'failed');
    assert.equal(classifyUploadError(new Error('network')), 'failed');
    assert.equal(classifyUploadError(null), 'failed');
  });

  it('BR-269: recognises the article write refusing a photo upload id', () => {
    assert.equal(isArticleImageUploadIdRejected(apiError('VALIDATION_FAILED', { 'body.coverImageUploadId': ['unknown'] })), true);
    assert.equal(isArticleImageUploadIdRejected(apiError('VALIDATION_FAILED', { 'body.imageUploadIds.2': ['used'] })), true);
    assert.equal(isArticleImageUploadIdRejected(apiError('VALIDATION_FAILED', { 'body.title': ['x'] })), false);
    assert.equal(isArticleImageUploadIdRejected(apiError('CONFLICT', { 'body.coverImageUploadId': ['x'] }, 409)), false);
    assert.equal(isArticleImageUploadIdRejected(undefined), false);
  });
});

describe('the cover image (single-image state, cropImageUpload.ts)', () => {
  const pic = file('c.jpg', 'image/jpeg', 100);

  it('starts empty, or on the stored image', () => {
    assert.deepEqual(initialCropImageState(null), { kind: 'empty' });
    assert.deepEqual(initialCropImageState(''), { kind: 'empty' });
    assert.deepEqual(initialCropImageState('https://s/c.jpg'), { kind: 'existing', remoteUrl: 'https://s/c.jpg' });
  });

  it('uploads, reports progress, and lands ready with the upload id', () => {
    let s = cropImageReducer(initialCropImageState('https://s/old.jpg'), { type: 'uploadStarted', file: pic, localUri: 'blob:1' });
    assert.equal(isCropImageUploading(s), true);
    assert.equal(previewUriOf(s), 'blob:1');
    s = cropImageReducer(s, { type: 'progress', pct: 140.4 });
    assert.equal(s.kind === 'uploading' ? s.pct : -1, 100);
    s = cropImageReducer(s, { type: 'uploadSucceeded', uploadId: 'up-1' });
    assert.deepEqual(s, { kind: 'ready', localUri: 'blob:1', uploadId: 'up-1' });
  });

  it('a failure falls back to what was shown before, and keeps the file for Retry', () => {
    let s = cropImageReducer(initialCropImageState('https://s/old.jpg'), { type: 'uploadStarted', file: pic, localUri: 'blob:1' });
    s = cropImageReducer(s, { type: 'uploadFailed', error: 'tooLarge' });
    assert.equal(s.kind, 'error');
    assert.equal(s.kind === 'error' ? s.file : undefined, pic);
    assert.equal(previewUriOf(s), 'https://s/old.jpg');
    assert.equal(cropImageSaveField(s, true), undefined);
  });

  it('BR-269 save value: undefined = unchanged, null = clear (edit only), id = set', () => {
    assert.equal(cropImageSaveField(initialCropImageState(null), false), undefined);
    assert.equal(cropImageSaveField(initialCropImageState('https://s/c.jpg'), true), undefined);
    const removed = cropImageReducer(initialCropImageState('https://s/c.jpg'), { type: 'removed' });
    assert.equal(cropImageSaveField(removed, true), null);
    assert.equal(cropImageSaveField(removed, false), undefined);
    assert.equal(cropImageSaveField({ kind: 'ready', localUri: 'blob:1', uploadId: 'up-9' }, false), 'up-9');
    const uploading = cropImageReducer(initialCropImageState(null), { type: 'uploadStarted', file: pic, localUri: 'blob:1' });
    assert.equal(cropImageSaveField(uploading, true), undefined);
  });

  it('cannot be removed mid-upload; a rejected pick shows an error over the previous state', () => {
    const uploading = cropImageReducer(initialCropImageState(null), { type: 'uploadStarted', file: pic, localUri: 'blob:1' });
    assert.equal(cropImageReducer(uploading, { type: 'removed' }), uploading);
    const rejected = cropImageReducer(initialCropImageState('https://s/c.jpg'), { type: 'pickRejected', error: 'wrongType' });
    assert.deepEqual(rejected, { kind: 'error', error: 'wrongType', previous: { kind: 'existing', remoteUrl: 'https://s/c.jpg' } });
  });
});

describe('the extra photos (gallery reducer, articleImageUpload.ts)', () => {
  const pic = (n: number): File => file(`p${n}.png`, 'image/png', 100);

  function add(state: ArticleGalleryState, key: string): ArticleGalleryState {
    return articleGalleryReducer(state, { type: 'added', key, file: pic(1), localUri: `blob:${key}` });
  }

  it('starts from the stored photos in sortOrder, or empty', () => {
    const s = initialArticleGalleryState([
      { id: 'b', url: 'https://s/b', sortOrder: 2 },
      { id: 'a', url: 'https://s/a', sortOrder: 1 },
    ]);
    assert.deepEqual(s.initialIds, ['a', 'b']);
    assert.deepEqual(s.items.map((i) => (i.kind === 'existing' ? i.uploadId : '')), ['a', 'b']);
    assert.equal(galleryThumbUri(s.items[0]!), 'https://s/a');
    assert.deepEqual(initialArticleGalleryState(undefined), { items: [], initialIds: [], notice: null });
  });

  it('uploads, then succeeds or fails, and a failed photo can be retried', () => {
    let s = add(initialArticleGalleryState([]), 'k1');
    assert.equal(galleryIsBusy(s), true);
    assert.equal(galleryThumbUri(s.items[0]!), 'blob:k1');
    s = articleGalleryReducer(s, { type: 'progress', key: 'k1', pct: 42.6 });
    assert.equal(s.items[0]?.kind === 'uploading' ? s.items[0].pct : -1, 43);
    s = articleGalleryReducer(s, { type: 'failed', key: 'k1', error: 'failed' });
    assert.equal(galleryHasFailed(s), true);
    assert.equal(galleryIsBusy(s), false);
    s = articleGalleryReducer(s, { type: 'retried', key: 'k1' });
    assert.equal(s.items[0]?.kind, 'uploading');
    s = articleGalleryReducer(s, { type: 'succeeded', key: 'k1', uploadId: 'up-1' });
    assert.deepEqual(s.items[0], { key: 'k1', kind: 'ready', localUri: 'blob:k1', uploadId: 'up-1' });
  });

  it('BR-269: six is the limit; a seventh pick is refused with a notice', () => {
    let s = initialArticleGalleryState([]);
    for (let i = 0; i < ARTICLE_EXTRA_IMAGES_MAX; i += 1) s = add(s, `k${i}`);
    assert.equal(galleryIsFull(s), true);
    s = add(s, 'k7');
    assert.equal(s.items.length, ARTICLE_EXTRA_IMAGES_MAX);
    assert.equal(s.notice, 'limit');
  });

  it('a photo cannot be removed while it uploads; once settled it can, and clears the notice', () => {
    let s = add(initialArticleGalleryState([]), 'k1');
    assert.equal(articleGalleryReducer(s, { type: 'removed', key: 'k1' }), s);
    s = articleGalleryReducer(s, { type: 'succeeded', key: 'k1', uploadId: 'up-1' });
    s = articleGalleryReducer(s, { type: 'pickRejected', error: 'wrongType' });
    assert.equal(s.notice, 'wrongType');
    s = articleGalleryReducer(s, { type: 'removed', key: 'k1' });
    assert.deepEqual(s.items, []);
    assert.equal(s.notice, null);
  });

  it('BR-269 save value: undefined when unchanged (or a create without photos), else the complete ordered set', () => {
    assert.equal(gallerySaveField(initialArticleGalleryState([]), false), undefined);
    const stored = initialArticleGalleryState([
      { id: 'a', url: 'u', sortOrder: 1 },
      { id: 'b', url: 'u', sortOrder: 2 },
    ]);
    assert.equal(gallerySaveField(stored, true), undefined);
    const removedOne = articleGalleryReducer(stored, { type: 'removed', key: 'existing-a' });
    assert.deepEqual(gallerySaveField(removedOne, true), ['b']);
    const removedAll = articleGalleryReducer(removedOne, { type: 'removed', key: 'existing-b' });
    assert.deepEqual(gallerySaveField(removedAll, true), []);
    let created = add(initialArticleGalleryState([]), 'k1');
    created = articleGalleryReducer(created, { type: 'succeeded', key: 'k1', uploadId: 'up-1' });
    created = add(created, 'k2');
    // Only stored and uploaded photos count; the screen blocks Save while one uploads.
    assert.deepEqual(gallerySaveField(created, false), ['up-1']);
  });

  it('lists the object URLs a transition dropped, so the view can revoke them', () => {
    let s = add(initialArticleGalleryState([{ id: 'a', url: 'https://s/a', sortOrder: 1 }]), 'k1');
    s = articleGalleryReducer(s, { type: 'succeeded', key: 'k1', uploadId: 'up-1' });
    const next = articleGalleryReducer(articleGalleryReducer(s, { type: 'removed', key: 'k1' }), { type: 'removed', key: 'existing-a' });
    assert.deepEqual(droppedLocalUris(s, next), ['blob:k1']);
    assert.deepEqual(droppedLocalUris(next, next), []);
  });
});
