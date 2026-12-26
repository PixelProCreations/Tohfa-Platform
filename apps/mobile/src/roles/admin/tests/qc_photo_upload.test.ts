/**
 * BR-314: the Receiving wizard's Quality Check Photos, pure parts
 * (screens/warehouse/receiving-qc/qcPhotoUpload.ts). Up to five photos, each
 * uploaded as a QC_PHOTO when picked; the quality check sends only the finished
 * photos' upload ids; a running or failed upload holds the wizard; removing a
 * photo removes it from the body; a retried submit re-sends the same ids and
 * uploads nothing again; only http(s) URLs from the answer are ever drawn.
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

import type { GoodsReceiptDto, QualityCheckCreate } from '../api/receiving';
import type { PickedCropImage } from '../screens/produce/cropImageUpload';
import { createReceivingKeyRing } from '../screens/warehouse/receiving-qc/mappers';
import {
  QC_PHOTOS_MAX,
  addQcPhoto,
  canAddQcPhoto,
  displayableQcPhotoUrls,
  initialQcPhotosState,
  qcPhotoUploadIds,
  qcPhotosBlocker,
  qcPhotosReducer,
  sendQcPhoto,
  uploadQcPhoto,
  withQcPhotos,
  type QcPhotosEvent,
  type QcPhotosState,
} from '../screens/warehouse/receiving-qc/qcPhotoUpload';
import { initialSubmissionState, submitReceiving } from '../screens/warehouse/receiving-qc/submission';

const FILE: PickedCropImage = { uri: 'file:///cache/dock-1.jpg', name: 'dock-1.jpg', contentType: 'image/jpeg', sizeBytes: 5 };

function problem(status: number, code: string, errors?: Record<string, string[]>): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status, code: code as never, ...(errors === undefined ? {} : { errors }) });
}

function run(events: QcPhotosEvent[], from: QcPhotosState = initialQcPhotosState): QcPhotosState {
  return events.reduce(qcPhotosReducer, from);
}

/** `n` photos, each uploaded as `up-<i>`. */
function uploaded(n: number): QcPhotosState {
  const events: QcPhotosEvent[] = [];
  for (let i = 1; i <= n; i += 1) {
    events.push({ type: 'added', localId: `p${i}`, file: FILE }, { type: 'uploaded', localId: `p${i}`, uploadId: `up-${i}` });
  }
  return run(events);
}

const BASE_BODY: QualityCheckCreate = {
  assignedGrade: 'GRADE_1',
  outcome: 'ACCEPTED',
  acceptedQtyKg: '100.000',
  rejectedQtyKg: '0.000',
  items: [
    { parameter: 'APPEARANCE', passed: true },
    { parameter: 'SIZE_UNIFORMITY', passed: true },
    { parameter: 'MOISTURE', passed: true },
    { parameter: 'DAMAGE_PEST', passed: true },
    { parameter: 'FRESHNESS', passed: true },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn(async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3, 4, 5]).buffer })));
  pickerMocks.keepLocalCopy.mockImplementation(async ({ files }: { files: { uri: string; fileName: string }[] }) =>
    files.map((f) => ({ status: 'success', localUri: `file:///cache/${f.fileName}`, sourceUri: f.uri })),
  );
});

describe('BR-314: at most five photos, and removal takes a photo out of what is sent', () => {
  it('BR-314: the limit is the API contract\'s five', () => {
    expect(QC_PHOTOS_MAX).toBe(5);
  });

  it('BR-314: a sixth photo is not added, and the Add box goes away at five', () => {
    const five = uploaded(5);
    expect(canAddQcPhoto(five)).toBe(false);
    expect(canAddQcPhoto(uploaded(4))).toBe(true);
    const six = run([{ type: 'added', localId: 'p6', file: FILE }], five);
    expect(six.photos).toHaveLength(5);
    expect(qcPhotoUploadIds(six)).toEqual(['up-1', 'up-2', 'up-3', 'up-4', 'up-5']);
  });

  it('BR-314: the same thumbnail id is never added twice', () => {
    const state = run([
      { type: 'added', localId: 'p1', file: FILE },
      { type: 'added', localId: 'p1', file: FILE },
    ]);
    expect(state.photos).toHaveLength(1);
  });

  it('BR-314: removing a finished or failed photo takes it out of the upload ids; a running upload cannot be removed', () => {
    let state = run([{ type: 'removed', localId: 'p2' }], uploaded(3));
    expect(qcPhotoUploadIds(state)).toEqual(['up-1', 'up-3']);

    state = run([
      { type: 'added', localId: 'f', file: FILE },
      { type: 'failed', localId: 'f', error: 'failed' },
      { type: 'removed', localId: 'f' },
    ], state);
    expect(state.photos.map((p) => p.localId)).toEqual(['p1', 'p3']);

    state = run([{ type: 'added', localId: 'u', file: FILE }, { type: 'removed', localId: 'u' }], state);
    expect(state.photos.map((p) => p.localId)).toEqual(['p1', 'p3', 'u']);
  });
});

describe('BR-314: upload progress, failure and retry', () => {
  it('BR-314: progress is clamped to 0-100; success records the upload id', () => {
    let state = run([{ type: 'added', localId: 'p1', file: FILE }, { type: 'progress', localId: 'p1', pct: 140.4 }]);
    expect(state.photos[0]!.status).toEqual({ kind: 'uploading', pct: 100 });
    state = run([{ type: 'uploaded', localId: 'p1', uploadId: 'up-9' }], state);
    expect(state.photos[0]!.status).toEqual({ kind: 'uploaded', uploadId: 'up-9' });
  });

  it('BR-314: a failed upload is kept on screen with its file, and retry starts it again', () => {
    let state = run([{ type: 'added', localId: 'p1', file: FILE }, { type: 'failed', localId: 'p1', error: 'failed' }]);
    expect(state.photos[0]).toMatchObject({ file: FILE, status: { kind: 'failed', error: 'failed' } });
    state = run([{ type: 'retried', localId: 'p1' }], state);
    expect(state.photos[0]!.status).toEqual({ kind: 'uploading', pct: 0 });
  });

  it('BR-314: a running upload holds the wizard, then a failed one does, then nothing', () => {
    const running = run([{ type: 'added', localId: 'p2', file: FILE }], uploaded(1));
    expect(qcPhotosBlocker(running)).toBe('uploading');
    const failed = run([{ type: 'failed', localId: 'p2', error: 'failed' }], running);
    expect(qcPhotosBlocker(failed)).toBe('failed');
    // The failed photo is never silently left out of the body: the wizard waits until it is retried or removed.
    expect(qcPhotoUploadIds(failed)).toEqual(['up-1']);
    expect(qcPhotosBlocker(run([{ type: 'removed', localId: 'p2' }], failed))).toBeNull();
    expect(qcPhotosBlocker(initialQcPhotosState)).toBeNull();
  });
});

describe('BR-314: uploading a QC photo', () => {
  it('BR-314: signs and PUTs the picked photo as QC_PHOTO and returns the upload id', async () => {
    signedUploadMocks.uploadSignedFile.mockResolvedValue({ id: 'up-1' });
    await expect(uploadQcPhoto(FILE)).resolves.toEqual({ kind: 'uploaded', uploadId: 'up-1' });
    const [input] = signedUploadMocks.uploadSignedFile.mock.calls[0]!;
    expect(input).toMatchObject({ purpose: 'QC_PHOTO', contentType: 'image/jpeg', sizeBytes: 5, fileName: 'dock-1.jpg' });
  });

  it('BR-314: a photo over the shared upload limit is refused before anything is read or signed', async () => {
    await expect(uploadQcPhoto({ ...FILE, sizeBytes: UPLOAD_MAX_BYTES + 1 })).resolves.toEqual({ kind: 'error', error: 'tooLarge' });
    expect(fetch).not.toHaveBeenCalled();
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
  });

  it('BR-314: failures are classified: 422 on sizeBytes is too large, 422 on contentType is wrong type, 403 or offline is failed', async () => {
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(problem(422, 'VALIDATION_FAILED', { 'body.sizeBytes': ['too big'] }));
    await expect(uploadQcPhoto(FILE)).resolves.toEqual({ kind: 'error', error: 'tooLarge' });
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(problem(422, 'VALIDATION_FAILED', { 'body.contentType': ['images only'] }));
    await expect(uploadQcPhoto(FILE)).resolves.toEqual({ kind: 'error', error: 'wrongType' });
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(problem(403, 'FORBIDDEN'));
    await expect(uploadQcPhoto(FILE)).resolves.toEqual({ kind: 'error', error: 'failed' });
    signedUploadMocks.uploadSignedFile.mockRejectedValueOnce(new NetworkError(new Error('x'), 'timeout'));
    await expect(uploadQcPhoto(FILE)).resolves.toEqual({ kind: 'error', error: 'failed' });
  });

  it('BR-314: add = pick, show at once, then upload; the events land in that order', async () => {
    pickerMocks.pick.mockResolvedValue([{ uri: 'content://x/1', name: 'dock-1.jpg', type: 'image/jpeg', size: 5 }]);
    signedUploadMocks.uploadSignedFile.mockImplementation(async (_input, opts: { onProgress?: (p: number) => void }) => {
      opts.onProgress?.(50);
      return { id: 'up-7' };
    });
    const events: QcPhotosEvent[] = [];
    await addQcPhoto(initialQcPhotosState, (e) => events.push(e), () => 'p1');
    expect(events.map((e) => e.type)).toEqual(['added', 'progress', 'uploaded']);
    expect(qcPhotoUploadIds(run(events))).toEqual(['up-7']);
  });

  it('BR-314: a refused pick (not an image) is reported and uploads nothing; a cancelled pick does nothing; at five the picker is not opened', async () => {
    pickerMocks.pick.mockResolvedValueOnce([{ uri: 'content://x/2', name: 'scan.pdf', type: 'application/pdf', size: 5 }]);
    const events: QcPhotosEvent[] = [];
    await addQcPhoto(initialQcPhotosState, (e) => events.push(e), () => 'p1');
    expect(events).toEqual([{ type: 'pickRejected', error: 'wrongType' }]);
    expect(run(events).pickError).toBe('wrongType');

    pickerMocks.pick.mockRejectedValueOnce({ code: 'OPERATION_CANCELED' });
    const none: QcPhotosEvent[] = [];
    await addQcPhoto(initialQcPhotosState, (e) => none.push(e), () => 'p1');
    expect(none).toEqual([]);

    pickerMocks.pick.mockClear();
    await addQcPhoto(uploaded(5), () => {}, () => 'p6');
    expect(pickerMocks.pick).not.toHaveBeenCalled();
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
  });

  it('BR-314: retrying a failed photo re-sends the same file', async () => {
    signedUploadMocks.uploadSignedFile.mockResolvedValue({ id: 'up-2' });
    const events: QcPhotosEvent[] = [];
    await sendQcPhoto('p1', FILE, (e) => events.push(e));
    const [input] = signedUploadMocks.uploadSignedFile.mock.calls[0]!;
    expect(input).toMatchObject({ purpose: 'QC_PHOTO', fileName: FILE.name });
    expect(events.at(-1)).toEqual({ type: 'uploaded', localId: 'p1', uploadId: 'up-2' });
  });
});

describe('BR-314: the quality check body', () => {
  it('BR-314: without photos the body is exactly what it was (no photoUploadIds key)', () => {
    const body = withQcPhotos(BASE_BODY, []);
    expect(body).toEqual(BASE_BODY);
    expect(body).not.toHaveProperty('photoUploadIds');
    expect(body).not.toHaveProperty('photos');
  });

  it('BR-314: the finished photos go as photoUploadIds, in the order added; never the old photos field', () => {
    const state = run([{ type: 'added', localId: 'late', file: FILE }], uploaded(2));
    const body = withQcPhotos(BASE_BODY, qcPhotoUploadIds(state));
    expect(body.photoUploadIds).toEqual(['up-1', 'up-2']);
    expect(body).not.toHaveProperty('photos');
    expect(() => withQcPhotos(BASE_BODY, ['a', 'b', 'c', 'd', 'e', 'f'])).toThrow(RangeError);
  });

  it('BR-314: a retried submit re-sends the same ids under the same Idempotency-Key and uploads nothing again', async () => {
    const receipt = { id: 'grn-1', status: 'AWAITING_QC' } as GoodsReceiptDto;
    const keyRing = createReceivingKeyRing(((n) => () => `key-${(n += 1)}`)(0));
    const photos = uploaded(2);
    const sent: { body: QualityCheckCreate; key: string }[] = [];
    let attempt = 0;
    const deps = {
      createReceipt: vi.fn(),
      receiptsOfPurchaseOrder: vi.fn(),
      receiptsOfListing: vi.fn(),
      getReceipt: vi.fn(async () => receipt),
      recordQualityCheck: vi.fn(async (id: string, body: QualityCheckCreate) => {
        sent.push({ body, key: keyRing.qcKey(id, body) });
        attempt += 1;
        if (attempt === 1) throw new NetworkError(new Error('timeout'), 'timeout');
        return { qualityCheck: { id: 'qc-1', goodsReceiptId: id, assignedGrade: 'GRADE_1', outcome: 'ACCEPTED', checkedAt: 'now', photos: ['https://files.test/qc_photo/a.jpg?sig=1'] } } as never;
      }),
    };
    const input = () => ({
      purchaseOrderId: 'po-1',
      createBody: { purchaseOrderId: 'po-1', warehouseId: 'wh-1', grossQtyKg: '100.000' },
      // Rebuilt on every attempt, as the wizard does.
      qcBody: withQcPhotos(BASE_BODY, qcPhotoUploadIds(photos)),
    });

    const first = await submitReceiving(initialSubmissionState([], receipt), input(), deps);
    expect(first.kind).toBe('failed');
    const second = await submitReceiving(first.state, input(), deps);
    expect(second.kind).toBe('done');

    expect(sent).toHaveLength(2);
    expect(sent[1]!.body).toEqual(sent[0]!.body);
    expect(sent[1]!.body.photoUploadIds).toEqual(['up-1', 'up-2']);
    expect(sent[1]!.key).toBe(sent[0]!.key);
    expect(signedUploadMocks.uploadSignedFile).not.toHaveBeenCalled();
  });
});

describe('BR-314: only signed URLs are drawn', () => {
  it('BR-314: http(s) URLs pass; a raw storage key, an empty value or nothing is dropped', () => {
    expect(
      displayableQcPhotoUrls([
        'https://files.test/qc_photo/a.jpg?sig=abc',
        'qc_photo/0b7c.jpg',
        '',
        'http://localhost:3000/storage/qc_photo/b.png?sig=1',
        'file:///cache/x.jpg',
      ]),
    ).toEqual(['https://files.test/qc_photo/a.jpg?sig=abc', 'http://localhost:3000/storage/qc_photo/b.png?sig=1']);
    expect(displayableQcPhotoUrls(undefined)).toEqual([]);
    expect(displayableQcPhotoUrls(null)).toEqual([]);
  });
});
