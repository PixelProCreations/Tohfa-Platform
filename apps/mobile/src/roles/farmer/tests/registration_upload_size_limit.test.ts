/**
 * BUG-08: registration Step 4 read every picked file fully into JS memory before anything checked
 * its size. A file of 25 MiB or more ran the app out of memory ("Network request failed") before
 * the server's size rule could answer, and the help text said "up to 10MB" while the real limit
 * is the shared signing limit, UPLOAD_MAX_BYTES (25 MiB; docs/openapi.yaml SignUploadRequest
 * `sizeBytes.maximum`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { UPLOAD_MAX_BYTES, UPLOAD_MAX_MEBIBYTES } from '@tohfa/shared-types';
import { createAsyncStorageMock } from '../../../tests/mocks/asyncStorageMock';

vi.mock('@react-native-async-storage/async-storage', () => createAsyncStorageMock());

const mocks = vi.hoisted(() => ({
  pickSingle: vi.fn(),
  signApplicationUpload: vi.fn(),
  uploadWithResume: vi.fn(),
}));

vi.mock('../native/documentPicker', () => ({
  default: {
    pickSingle: mocks.pickSingle,
    isCancel: () => false,
    types: { pdf: 'application/pdf', images: 'image/*' },
  },
}));
vi.mock('../api/registration', () => ({
  signApplicationUpload: mocks.signApplicationUpload,
  createFarmerApplication: vi.fn(),
  saveFarmerApplicationStep: vi.fn(),
}));
vi.mock('../api/uploader', () => ({ uploadWithResume: mocks.uploadWithResume }));

import { pickAndUpload } from '../screens/registration/step4Documents/pickAndUpload';
import { s4 } from '../screens/registration/step4Documents/i18n';
import { setLocale } from '../../../i18n/farmer';
import type { DocState } from '../screens/registration/step4Documents/types';

function picked(size: number | null) {
  return { uri: 'content://x', fileCopyUri: 'file:///cache/patta.pdf', name: 'patta.pdf', type: 'application/pdf', size };
}

/** Runs pickAndUpload and returns the final row state the screen would show. */
async function run(): Promise<DocState> {
  let state = { file: null, uploading: false, progress: 0, error: null, fileUrl: null } as unknown as DocState;
  const setter = (next: DocState | ((s: DocState) => DocState)) => {
    state = typeof next === 'function' ? next(state) : next;
  };
  await pickAndUpload('app-1', 'FARM_DOC', setter as React.Dispatch<React.SetStateAction<DocState>>);
  return state;
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
  setLocale('en');
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BUG-08: registration upload size limit', () => {
  it('a file over UPLOAD_MAX_BYTES is refused before it is read, signed or uploaded, naming the real limit', async () => {
    mocks.pickSingle.mockResolvedValueOnce(picked(UPLOAD_MAX_BYTES + 1));
    const state = await run();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.signApplicationUpload).not.toHaveBeenCalled();
    expect(mocks.uploadWithResume).not.toHaveBeenCalled();
    expect(state.uploading).toBe(false);
    expect(state.error).toBe(s4('errTooLarge', { max: UPLOAD_MAX_MEBIBYTES }));
    expect(state.error).toContain(String(UPLOAD_MAX_MEBIBYTES));
  });

  it('a file of exactly UPLOAD_MAX_BYTES is still read and uploaded (the limit is inclusive, as the server is)', async () => {
    mocks.pickSingle.mockResolvedValueOnce(picked(UPLOAD_MAX_BYTES));
    fetchMock.mockResolvedValueOnce({ arrayBuffer: async () => new ArrayBuffer(8) });
    mocks.signApplicationUpload.mockResolvedValueOnce({ uploadUrl: 'https://u', fileUrl: 'https://f' });
    mocks.uploadWithResume.mockResolvedValueOnce({ fileUrl: 'https://f' });
    const state = await run();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(state.error).toBeNull();
    expect(state.fileUrl).toBe('https://f');
  });

  it('when the picker reports no size, the bytes read are checked before signing', async () => {
    mocks.pickSingle.mockResolvedValueOnce(picked(null));
    fetchMock.mockResolvedValueOnce({ arrayBuffer: async () => new ArrayBuffer(UPLOAD_MAX_BYTES + 1) });
    const state = await run();
    expect(mocks.signApplicationUpload).not.toHaveBeenCalled();
    expect(state.error).toBe(s4('errTooLarge', { max: UPLOAD_MAX_MEBIBYTES }));
  });

  it('the help text states the real limit in English and Tamil, never 10 MB', () => {
    for (const locale of ['en', 'ta'] as const) {
      setLocale(locale);
      const text = s4('formats', { max: UPLOAD_MAX_MEBIBYTES });
      expect(text).toContain(String(UPLOAD_MAX_MEBIBYTES));
      expect(text).not.toMatch(/\b10\s?MB/);
      expect(s4('errTooLarge', { max: UPLOAD_MAX_MEBIBYTES })).toContain(String(UPLOAD_MAX_MEBIBYTES));
    }
    setLocale('en');
  });
});
