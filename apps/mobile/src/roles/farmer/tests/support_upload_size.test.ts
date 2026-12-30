/**
 * BR-36: a support attachment over the size cap is refused BEFORE it is read into memory.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const signUpload = vi.hoisted(() => vi.fn());
vi.mock('../../../shell/uploads/signedUpload', () => ({ signUpload, uploadToSignedTarget: vi.fn() }));

import { SUPPORT_MAX_FILE_BYTES, uploadSupportAttachment } from '../api/supportTickets';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('uploadSupportAttachment size gate', () => {
  it('BR-36: rejects an oversize file from picker metadata without fetching (reading) it', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await expect(
      uploadSupportAttachment({
        uri: 'file:///cache/big.pdf',
        fileName: 'big.pdf',
        contentType: 'application/pdf',
        sizeBytes: SUPPORT_MAX_FILE_BYTES + 1,
      }),
    ).rejects.toThrow('FILE_TOO_LARGE');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(signUpload).not.toHaveBeenCalled();
  });
});
