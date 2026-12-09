/**
 * Regression for single-PUT uploads on non-resumable signed targets
 * (`uploadWithResume`), which caused a 500 on whole-object uploads.
 *
 * A signed target with `resumable: false` (every local/mock target, and an Azure
 * block-blob PUT) is a whole-object PUT: each request REPLACES the stored blob.
 * `uploadWithResume` nevertheless cut every file into 64 KiB pieces and PUT each
 * one to that same URL without a Content-Range. So the server saw the first
 * 64 KiB of the photo as if it were the whole file -- sharp could not decode the
 * cut-off WebP and the mock route answered 500 -- and any file that did get
 * through ended up as only its LAST 64 KiB.
 *
 * Also: a failed upload used to throw `Upload chunk failed with status 500: {raw
 * problem+json}`, which the app showed verbatim. It now throws an ApiError
 * carrying the parsed problem so formatErrorMessage can word it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uploadWithResume, resetAllUploadSessions } from '../api/uploader';
import { ApiError, formatErrorMessage } from '../../../shell/api/client';

describe('uploadWithResume: non-resumable targets', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetAllUploadSessions();
  });

  it('sends the whole file in ONE request when the target is not resumable', async () => {
    const bodies: Array<Uint8Array> = [];
    const headers: Array<Record<string, string>> = [];
    global.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(init?.body as Uint8Array);
      headers.push((init?.headers ?? {}) as Record<string, string>);
      return new Response(null, { status: 201 });
    });
    const data = new Uint8Array(200 * 1024).map((_, i) => i % 256);

    const result = await uploadWithResume({
      uploadUrl: 'https://storage.test/v1/uploads/mock/profile_photo/a.webp',
      fileUrl: 'https://storage.test/storage/profile_photo/a.webp',
      resumable: false,
      data,
      contentType: 'image/webp',
    });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(bodies[0]?.length).toBe(data.length);
    expect(headers[0]?.['Content-Range']).toBeUndefined();
    expect(result.totalBytes).toBe(data.length);
  });

  it('still chunks with Content-Range when the target IS resumable', async () => {
    const ranges: string[] = [];
    global.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      ranges.push(((init?.headers ?? {}) as Record<string, string>)['Content-Range'] ?? 'none');
      return new Response(null, { status: 200 });
    });
    await uploadWithResume({
      uploadUrl: 'https://storage.test/resumable/a',
      fileUrl: 'https://storage.test/a',
      resumable: true,
      data: new Uint8Array(128 * 1024),
      contentType: 'image/jpeg',
      chunkSize: 64 * 1024,
    });
    expect(ranges).toEqual(['bytes 0-65535/131072', 'bytes 65536-131071/131072']);
  });

  it('a problem+json failure throws an ApiError, so the app shows a worded message, not the raw body', async () => {
    const problem = {
      type: 'https://docs.tohfa.in/problems/validation',
      title: 'Validation failed',
      status: 422,
      code: 'VALIDATION_FAILED',
      detail: 'The image could not be read: the file is incomplete or corrupt. Please upload it again.',
    };
    global.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify(problem), { status: 422, headers: { 'Content-Type': 'application/problem+json' } }),
    );

    const err = await uploadWithResume({
      uploadUrl: 'https://storage.test/v1/uploads/mock/profile_photo/b.webp',
      fileUrl: 'https://storage.test/storage/profile_photo/b.webp',
      data: new Uint8Array(10),
      contentType: 'image/webp',
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(422);
    const message = formatErrorMessage(err, 'fallback');
    expect(message).toBe(problem.detail);
    expect(message).not.toContain('{');
  });

  it('a non-problem failure body is never echoed into the error message', async () => {
    global.fetch = vi.fn(async () => new Response('<html>Bad Gateway</html>', { status: 502 }));
    const err = await uploadWithResume({
      uploadUrl: 'https://storage.test/x',
      fileUrl: 'https://storage.test/x',
      data: new Uint8Array(10),
      contentType: 'image/jpeg',
    }).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain('502');
    expect((err as Error).message).not.toContain('<html>');
  });
});
