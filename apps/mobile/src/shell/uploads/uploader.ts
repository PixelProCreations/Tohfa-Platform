/**
 * Resumable file upload manager (S-46), shared by every role. Moved here from
 * roles/farmer/api/uploader.ts, which re-exports it unchanged.
 * Honours the `resumable` flag from POST /uploads/sign.
 * A killed or interrupted upload resumes from the last uploaded offset instead of restarting from zero.
 */
import {
  ApiError,
  isAndroidLocalhostFallbackCandidate,
  toAndroidLocalhostFallbackUrl,
} from '../api/client';

/**
 * The error for a non-2xx upload response. A problem+json body (the API's own
 * local/mock target) becomes an ApiError so callers can branch on `code` and
 * `formatErrorMessage` can word it; anything else (a provider's XML/HTML error
 * page) is reduced to its status -- the raw body is never put in a message a
 * screen might show.
 */
async function uploadFailure(res: Response): Promise<Error> {
  const text = await res.text().catch(() => '');
  try {
    const parsed: unknown = JSON.parse(text);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'code' in parsed &&
      'status' in parsed &&
      'title' in parsed
    ) {
      return new ApiError(parsed as ConstructorParameters<typeof ApiError>[0]);
    }
  } catch {
    // Not JSON: fall through to the status-only error.
  }
  return new Error(`Upload failed with status ${res.status}`);
}

export interface UploadOptions {
  uploadUrl: string;
  fileUrl: string;
  resumable?: boolean | undefined;
  data: Uint8Array | string;
  contentType: string;
  chunkSize?: number | undefined;
  onProgress?: ((progressPct: number, uploadedBytes: number, totalBytes: number) => void) | undefined;
  abortSignal?: AbortSignal | undefined;
  /**
   * Extra headers the presigned target requires -- e.g. a real Azure block-blob
   * upload needs `x-ms-blob-type: BlockBlob`, which `SignedUploadTarget.headers`
   * (apps/api/src/storage/blobStorage.ts) already carries but this function used to
   * ignore, hardcoding only Content-Type. Merged on top of the headers this function
   * builds itself; Content-Range for a resumable chunk is still added afterwards so
   * it can never be shadowed by a caller-supplied value.
   */
  headers?: Record<string, string> | undefined;
  /**
   * The HTTP method the presigned target expects. `SignedUploadTarget.method` is
   * typed as `'PUT' | 'POST'`, though every signer in this codebase issues 'PUT'
   * today -- defaults to 'PUT' to match that, and stays overridable in case a future
   * signer varies it.
   */
  method?: string | undefined;
}

export interface UploadResult {
  fileUrl: string;
  totalBytes: number;
  resumed: boolean;
  resumedFromByte: number;
}

export interface UploadSessionState {
  uploadUrl: string;
  totalBytes: number;
  uploadedBytes: number;
  resumable: boolean;
  lastUpdated: number;
}

// In-memory / session store for tracking upload progress across retries
const uploadSessions = new Map<string, UploadSessionState>();

export function getUploadSession(uploadUrl: string): UploadSessionState | undefined {
  return uploadSessions.get(uploadUrl);
}

export function clearUploadSession(uploadUrl: string): void {
  uploadSessions.delete(uploadUrl);
}

export function resetAllUploadSessions(): void {
  uploadSessions.clear();
}

/**
 * Uploads a file or buffer to the signed target, resuming from the last offset if resumable.
 */
export async function uploadWithResume(options: UploadOptions): Promise<UploadResult> {
  const {
    uploadUrl,
    fileUrl,
    resumable = false,
    data,
    contentType,
    chunkSize = 64 * 1024, // 64 KB chunks
    onProgress,
    abortSignal,
  } = options;

  const totalBytes = typeof data === 'string' ? new TextEncoder().encode(data).length : data.length;

  let session = uploadSessions.get(uploadUrl);
  const isResumeEligible = resumable && session !== undefined && session.uploadedBytes > 0 && session.uploadedBytes < totalBytes;

  const startOffset = isResumeEligible && session ? session.uploadedBytes : 0;
  const resumed = startOffset > 0;

  if (!session) {
    session = {
      uploadUrl,
      totalBytes,
      uploadedBytes: startOffset,
      resumable,
      lastUpdated: Date.now(),
    };
    uploadSessions.set(uploadUrl, session);
  }

  // Convert string or Uint8Array to sliceable bytes
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;

  let currentOffset = startOffset;

  // A non-resumable target (every local/mock target, and an Azure block-blob PUT) is a
  // whole-object PUT: each request REPLACES the stored file. Splitting the file into
  // pieces there stores only a fragment -- the server saw the first 64 KiB of a farmer's
  // profile photo as the whole image and could not decode it (BR-248). Only a resumable
  // target, which reassembles by Content-Range, may receive chunks.
  const effectiveChunkSize = resumable ? chunkSize : Math.max(totalBytes, 1);

  // The URL this call actually fetches. Starts as the signed `uploadUrl` and,
  // if a chunk's fetch throws at the network layer (not an HTTP error status)
  // while pointing at `localhost` on an Android emulator, is swapped once for
  // the `10.0.2.2` host-loopback alias -- the same substitution
  // shell/api/client.ts's request() already does for JSON calls. This
  // function's fetch is a raw byte PUT to a presigned target, so it never
  // goes through request() and can't reuse that retry directly.
  //
  // The upload SESSION below stays keyed by the original `uploadUrl` param
  // throughout, never by `effectiveUploadUrl`: a caller resuming an
  // interrupted upload calls this function again with the same signed
  // `uploadUrl` it started with (it has no idea a substitution happened), so
  // the session map lookup must not depend on which host actually served a
  // given attempt.
  let effectiveUploadUrl = uploadUrl;

  while (currentOffset < totalBytes) {
    if (abortSignal?.aborted) {
      throw new Error('Upload aborted by user');
    }

    const nextOffset = Math.min(currentOffset + effectiveChunkSize, totalBytes);
    const chunk = bytes.slice(currentOffset, nextOffset);

    // Build headers for chunk upload. Caller-supplied headers (e.g. the presigned
    // target's `x-ms-blob-type: BlockBlob`) are merged in first so they are never
    // silently dropped; Content-Range is then always added/overwritten afterwards so
    // a resumable chunk's own protocol header can never be shadowed by a caller value.
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      ...options.headers,
    };

    if (resumable) {
      headers['Content-Range'] = `bytes ${currentOffset}-${nextOffset - 1}/${totalBytes}`;
    }

    try {
      const doFetch = (url: string) =>
        fetch(url, {
          method: options.method ?? 'PUT',
          headers,
          body: chunk,
          signal: abortSignal,
        });

      let res: Response;
      try {
        res = await doFetch(effectiveUploadUrl);
      } catch (networkErr) {
        // A genuine fetch/network-layer throw (RN's generic "Network request
        // failed"), not an HTTP error response -- eligible for the same
        // localhost -> 10.0.2.2 substitution client.ts's request() uses.
        // Only tried once: if effectiveUploadUrl has already been swapped to
        // the fallback host, this branch's guard is false and the error
        // propagates instead of retrying the same host forever.
        if (
          effectiveUploadUrl === uploadUrl &&
          isAndroidLocalhostFallbackCandidate(effectiveUploadUrl)
        ) {
          const fallbackUrl = toAndroidLocalhostFallbackUrl(effectiveUploadUrl);
          res = await doFetch(fallbackUrl);
          // Success: latch it so every remaining chunk in this call goes
          // straight to the working host instead of re-attempting (and
          // re-failing on) localhost first each time.
          effectiveUploadUrl = fallbackUrl;
        } else {
          throw networkErr;
        }
      }

      if (!res.ok) {
        throw await uploadFailure(res);
      }

      currentOffset = nextOffset;
      session.uploadedBytes = currentOffset;
      session.lastUpdated = Date.now();

      const progressPct = Math.round((currentOffset / totalBytes) * 100);
      onProgress?.(progressPct, currentOffset, totalBytes);
    } catch (err) {
      // Keep session progress intact for subsequent resume if resumable
      if (!resumable) {
        session.uploadedBytes = 0;
      }
      throw err;
    }
  }

  // Upload complete — clean up session
  uploadSessions.delete(uploadUrl);

  return {
    fileUrl,
    totalBytes,
    resumed,
    resumedFromByte: startOffset,
  };
}
