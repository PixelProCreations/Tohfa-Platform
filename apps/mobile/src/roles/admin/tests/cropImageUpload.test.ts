/**
 * BR-263: the Add / Edit Crop Type image control, pure parts. Picking (only
 * JPEG / PNG / WebP), uploading as CROP_IMAGE through the shared signed-upload
 * pipeline, classifying a failure (the server is the authority on size: a 422
 * on `body.sizeBytes` from POST /uploads/sign means "too large"), and the
 * control's state model with the exact `imageUploadId` value Save sends.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UPLOAD_MAX_BYTES } from '@tohfa/shared-types';
import { ApiError, NetworkError } from '../../../shell/api/client';

const pickerMocks = vi.hoisted(() => ({
  pick: vi.fn(),
  keepLocalCopy: vi.fn(),
  isErrorWithCode: vi.fn((e: unknown) => typeof e === 'object' && e !== null && 'code' in e),
  errorCodes: { OPERATION_CANCELED: 'OPERATION_CANCELED' },
  types: { images: 'public.image', pdf: 'com.adobe.pdf' },
}));
vi.mock('@react-native-documents/picker', () => pickerMocks);

const signedUploadMocks = vi.hoisted(() => ({ uploadSignedFile: vi.fn() }));
vi.mock('../../../shell/uploads/signedUpload', () => signedUploadMocks);

import {
  classifyCropImageError,
  cropImageReducer,
  cropImageSaveField,
  initialCropImageState,
  isCropImageUploadIdRejected,
  isCropImageUploading,
  pickCropImage,
  previewUriOf,
  uploadCropImage,
  type CropImageState,
  type PickedCropImage,
} from '../screens/produce/cropImageUpload';

function problem(status: number, code: string, errors?: Record<string, string[]>): ApiError {
  return new ApiError({
    type: 'about:blank',
    title: 'x',
    status,
    code: code as never,
    ...(errors === undefined ? {} : { errors }),
  });
}

const FILE: PickedCropImage = { uri: 'file:///cache/carrot.jpg', name: 'carrot.jpg', contentType: 'image/jpeg', sizeBytes: 5 };

beforeEach(() => {
  vi.clearAllMocks();
  pickerMocks.keepLocalCopy.mockImplementation(async ({ files }: { files: { uri: string; fileName: string }[] }) =>
    files.map((f) => ({ status: 'success', localUri: `file:///cache/${f.fileName}`, sourceUri: f.uri })),
  );
});

describe('BR-263a: picking a crop image accepts JPEG, PNG and WebP only', () => {
  it('BR-263a: asks the picker for images only, one file', async () => {
    pickerMocks.pick.mockResolvedValue([{ uri: 'content://x/1', name: 'a.jpg', type: 'image/jpeg', size: 10 }]);
    await pickCropImage();
    expect(pickerMocks.pick).toHaveBeenCalledWith({ type: [pickerMocks.types.images], allowMultiSelection: false });
  });

  it.each([
    ['image/jpeg', 'a.jpg', 'image/jpeg'],
    ['image/jpg', 'a.JPG', 'image/jpeg'],
    ['image/png', 'b.png', 'image/png'],
    ['image/webp', 'c.webp', 'image/webp'],
    [null, 'd.jpeg', 'image/jpeg'],
    [null, 'e.PNG', 'image/png'],
    [null, 'f.webp', 'image/webp'],
  ])('BR-263a: %s %s is picked as %s, from a local copy', async (type, name, expected) => {
    pickerMocks.pick.mockResolvedValue([{ uri: 'content://x/1', name, type, size: 10 }]);
    const out = await pickCropImage();
    expect(out).toEqual({ kind: 'picked', file: { uri: `file:///cache/${name}`, name, contentType: expected, sizeBytes: 10 } });
  });

  it.each([
    ['image/heic', 'a.heic'],
    ['image/gif', 'b.gif'],
    ['application/pdf', 'c.pdf'],
    [null, 'd.bmp'],
    [null, 'noextension'],
  ])('BR-263a: %s %s is rejected as the wrong type, without a local copy', async (type, name) => {
    pickerMocks.pick.mockResolvedValue([{ uri: 'content://x/1', name, type, size: 10 }]);
    expect(await pickCropImage()).toEqual({ kind: 'wrongType' });
    expect(pickerMocks.keepLocalCopy).not.toHaveBeenCalled();
  });

  it('BR-263a: a cancelled picker is "cancelled", any other picker error is "failed"', async () => {
    pickerMocks.pick.mockRejectedValueOnce({ code: 'OPERATION_CANCELED' });
    expect(await pickCropImage()).toEqual({ kind: 'cancelled' });
    pickerMocks.pick.mockResolvedValueOnce([]);
    expect(await pickCropImage()).toEqual({ kind: 'cancelled' });
    pickerMocks.pick.mockRejectedValueOnce(new Error('boom'));
    expect(await pickCropImage()).toEqual({ kind: 'failed' });
  });

  it('BR-263a: falls back to the picked uri when the local copy fails', async () => {
    pickerMocks.pick.mockResolvedValue([{ uri: 'content://x/1', name: 'a.png', type: 'image/png', size: 10 }]);
    pickerMocks.keepLocalCopy.mockRejectedValueOnce(new Error('no space'));
    expect(await pickCropImage()).toEqual({ kind: 'picked', file: { uri: 'content://x/1', name: 'a.png', contentType: 'image/png', sizeBytes: 10 } });
  });
});

describe('BR-263b: uploading a crop image', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5]).buffer })));
  });

  it('BR-263b: signs as CROP_IMAGE with the real byte size, PUTs the bytes and returns the upload id', async () => {
    signedUploadMocks.uploadSignedFile.mockResolvedValue({ id: 'up-1' });
    const progress = vi.fn();
    signedUploadMocks.uploadSignedFile.mockImplementation(async (_input, opts: { onProgress?: (p: number) => void }) => {
      opts.onProgress?.(40);
      return { id: 'up-1' };
    });
    const out = await uploadCropImage(FILE, progress);
    expect(out).toEqual({ kind: 'uploaded', uploadId: 'up-1' });
    const [input] = signedUploadMocks.uploadSignedFile.mock.calls[0]!;
    expect(input).toMatchObject({ purpose: 'CROP_IMAGE', contentType: 'image/jpeg', sizeBytes: 5, fileName: 'carrot.jpg' });
    expect(Array.from(input.data as Uint8Array)).toEqual([1, 2, 3, 4, 5]);
    expect(progress).toHaveBeenCalledWith(40);
  });

  it('BR-263b: has no size cap of its own: the server decides (a 422 on body.sizeBytes is "too large")', async () => {
    signedUploadMocks.uploadSignedFile.mockRejectedValue(problem(422, 'VALIDATION_FAILED', { 'body.sizeBytes': ['too big'] }));
    expect(await uploadCropImage(FILE)).toEqual({ kind: 'error', error: 'tooLarge' });
    expect(signedUploadMocks.uploadSignedFile).toHaveBeenCalledTimes(1);
  });

  it('BR-263b: over the shared UPLOAD_MAX_BYTES is "too large" without signing: by the picked size, or the bytes read', async () => {
    expect(await uploadCropImage({ ...FILE, sizeBytes: UPLOAD_MAX_BYTES + 1 })).toEqual({ kind: 'error', error: 'tooLarge' });
    expect(fetch).not.toHaveBeenCalled();
    vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(UPLOAD_MAX_BYTES + 1) })));
    expect(await uploadCropImage({ ...FILE, sizeBytes: null })).toEqual({ kind: 'error', error: 'tooLarge' });
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
    // Exactly the limit is allowed through to the server.
    vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new Uint8Array([1]).buffer })));
    signedUploadMocks.uploadSignedFile.mockResolvedValueOnce({ id: 'up-ok' });
    expect(await uploadCropImage({ ...FILE, sizeBytes: UPLOAD_MAX_BYTES })).toEqual({ kind: 'uploaded', uploadId: 'up-ok' });
  });

  it('BR-263b: a file that cannot be read is "failed"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('gone'))));
    expect(await uploadCropImage(FILE)).toEqual({ kind: 'error', error: 'failed' });
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
  });
});

describe('BR-263c: classifying an upload failure', () => {
  it('BR-263c: 422 on body.sizeBytes and a 413 are "too large"', () => {
    expect(classifyCropImageError(problem(422, 'VALIDATION_FAILED', { 'body.sizeBytes': ['max'] }))).toBe('tooLarge');
    expect(classifyCropImageError(problem(413, 'PAYLOAD_TOO_LARGE'))).toBe('tooLarge');
  });
  it('BR-263c: 422 on body.contentType is "wrong type"', () => {
    expect(classifyCropImageError(problem(422, 'VALIDATION_FAILED', { 'body.contentType': ['not allowed'] }))).toBe('wrongType');
  });
  it('BR-263c: anything else (other 422, 403, 500, network, a plain Error) is "failed"', () => {
    expect(classifyCropImageError(problem(422, 'VALIDATION_FAILED', { 'body.purpose': ['x'] }))).toBe('failed');
    expect(classifyCropImageError(problem(403, 'FORBIDDEN'))).toBe('failed');
    expect(classifyCropImageError(problem(500, 'INTERNAL'))).toBe('failed');
    expect(classifyCropImageError(new NetworkError(new Error('x'), 'timeout'))).toBe('failed');
    expect(classifyCropImageError(new Error('PUT 500'))).toBe('failed');
  });
});

describe('BR-263c: a save the server refused because of the image', () => {
  it('BR-263c: only a 422 on body.imageUploadId counts', () => {
    expect(isCropImageUploadIdRejected(problem(422, 'VALIDATION_FAILED', { 'body.imageUploadId': ['unknown'] }))).toBe(true);
    expect(isCropImageUploadIdRejected(problem(422, 'VALIDATION_FAILED', { 'body.name': ['x'] }))).toBe(false);
    expect(isCropImageUploadIdRejected(problem(409, 'CONFLICT'))).toBe(false);
    expect(isCropImageUploadIdRejected(new Error('x'))).toBe(false);
  });
});

describe('BR-263d: the control state and the imageUploadId Save sends', () => {
  const run = (s: CropImageState, ...events: Parameters<typeof cropImageReducer>[1][]) => events.reduce(cropImageReducer, s);

  it('BR-263d: starts empty for a new crop, or showing the crop\'s current image', () => {
    expect(initialCropImageState(undefined)).toEqual({ kind: 'empty' });
    expect(initialCropImageState(null)).toEqual({ kind: 'empty' });
    expect(initialCropImageState('')).toEqual({ kind: 'empty' });
    expect(initialCropImageState('https://s/x.jpg?sig')).toEqual({ kind: 'existing', remoteUrl: 'https://s/x.jpg?sig' });
  });

  it('BR-263d: upload flow: uploading with progress, then ready with the id; the preview is the local file', () => {
    let s = run(initialCropImageState(undefined), { type: 'uploadStarted', file: FILE });
    expect(s).toMatchObject({ kind: 'uploading', localUri: FILE.uri, pct: 0 });
    expect(isCropImageUploading(s)).toBe(true);
    s = run(s, { type: 'progress', pct: 55 });
    expect(s).toMatchObject({ kind: 'uploading', pct: 55 });
    expect(previewUriOf(s)).toBe(FILE.uri);
    s = run(s, { type: 'uploadSucceeded', uploadId: 'up-9' });
    expect(s).toEqual({ kind: 'ready', localUri: FILE.uri, uploadId: 'up-9' });
    expect(isCropImageUploading(s)).toBe(false);
  });

  it('BR-263d: create (no image on open) sends undefined (no image) or the new upload id, never null', () => {
    const empty = initialCropImageState(undefined);
    expect(cropImageSaveField(empty, false)).toBeUndefined();
    const ready = run(empty, { type: 'uploadStarted', file: FILE }, { type: 'uploadSucceeded', uploadId: 'up-1' });
    expect(cropImageSaveField(ready, false)).toBe('up-1');
    expect(cropImageSaveField(run(ready, { type: 'removed' }), false)).toBeUndefined();
  });

  it('BR-263d: edit with an existing image and no change sends nothing', () => {
    expect(cropImageSaveField(initialCropImageState('https://s/x.jpg'), true)).toBeUndefined();
    expect(cropImageSaveField(initialCropImageState(undefined), false)).toBeUndefined();
  });

  it('BR-263d: edit replace sends the new id; edit remove of an existing image sends null', () => {
    const existing = initialCropImageState('https://s/x.jpg');
    const replaced = run(existing, { type: 'uploadStarted', file: FILE }, { type: 'uploadSucceeded', uploadId: 'up-2' });
    expect(cropImageSaveField(replaced, true)).toBe('up-2');
    expect(cropImageSaveField(run(existing, { type: 'removed' }), true)).toBeNull();
    // Replace then remove: the crop had an image, so it is still a removal.
    expect(cropImageSaveField(run(replaced, { type: 'removed' }), true)).toBeNull();
    // A crop with no image: uploading then removing is no change at all.
    const none = initialCropImageState(undefined);
    const added = run(none, { type: 'uploadStarted', file: FILE }, { type: 'uploadSucceeded', uploadId: 'up-3' });
    expect(cropImageSaveField(run(added, { type: 'removed' }), false)).toBeUndefined();
  });

  it('BR-263d: a failed upload keeps what was there before (and its save value); Retry needs the file', () => {
    const existing = initialCropImageState('https://s/x.jpg');
    const failed = run(existing, { type: 'uploadStarted', file: FILE }, { type: 'uploadFailed', error: 'failed' });
    expect(failed).toMatchObject({ kind: 'error', error: 'failed', file: FILE, previous: existing });
    expect(previewUriOf(failed)).toBe('https://s/x.jpg');
    expect(cropImageSaveField(failed, true)).toBeUndefined();

    const rejected = run(existing, { type: 'removed' }, { type: 'pickRejected', error: 'wrongType' });
    expect(rejected).toMatchObject({ kind: 'error', error: 'wrongType', previous: { kind: 'empty' } });
    expect(rejected).not.toHaveProperty('file');
    expect(cropImageSaveField(rejected, true)).toBeNull();
  });

  it('BR-263d: while uploading the save value is undefined (Save is disabled meanwhile)', () => {
    const uploading = run(initialCropImageState('https://s/x.jpg'), { type: 'uploadStarted', file: FILE });
    expect(cropImageSaveField(uploading, true)).toBeUndefined();
  });
});
