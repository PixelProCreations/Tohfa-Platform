/**
 * The decisions behind every "Preview" button (DocumentPreviewButton +
 * useDocumentPreview), kept React-free and import-free so apps/mobile's
 * plain-Node vitest can cover them: apps/mobile/src/tests/document_preview_model.test.ts.
 *
 * Generalises the soil lab report (soilReportPreview.ts) and certificate
 * (certificateDocument.ts) flows. A document's URL either
 * - is already on the row (`url`): a signed read URL the list / detail
 *   response carried, or
 * - is minted on tap (`getUrl`): the screen's own fetcher, which asks the
 *   server for a fresh short-lived signed URL on every tap, so an expired one
 *   is never reused.
 *
 * This file knows nothing about the API client: whether an error means "no
 * such file" (a 404) is the caller's `isNotFound`, because the error classes
 * live in apps/mobile's shell, which this package must not import.
 */

export interface DocumentPreviewResolvedUrl {
  url: string | null | undefined;
  contentType?: string | null | undefined;
}

export type DocumentPreviewUrlResult = string | DocumentPreviewResolvedUrl | null | undefined;

export type DocumentPreviewSource =
  | { url: string | null | undefined; contentType?: string | null | undefined }
  | { getUrl: (signal?: AbortSignal) => Promise<DocumentPreviewUrlResult>; contentType?: string | null | undefined };

/**
 * - `open`: a URL for the DocumentViewer (images / PDFs in-app, anything else
 *   handed to another app from inside the viewer).
 * - `noDocument`: nothing to show (no file on the row, the fetcher found none,
 *   or `isNotFound` said so -- deleted / not yours).
 * - `failed`: anything else (server error, offline); carries the error for the
 *   screen's own message, never a URL.
 * - `cancelled`: the request was aborted (screen left); show nothing.
 */
export type DocumentPreviewOutcome =
  | { kind: 'open'; url: string; contentType?: string }
  | { kind: 'noDocument' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'cancelled' };

function nonBlank(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function openOutcome(url: string, contentType: string | null): DocumentPreviewOutcome {
  return contentType === null ? { kind: 'open', url } : { kind: 'open', url, contentType };
}

/**
 * Whether a row gets a Preview button at all. A row with a known-empty URL has
 * nothing to preview; a minted-on-tap source always gets one, because only the
 * server can say whether the file exists.
 */
export function hasPreviewableDocument(source: DocumentPreviewSource): boolean {
  if ('getUrl' in source) return true;
  return nonBlank(source.url) !== null;
}

export async function resolveDocumentPreview(
  source: DocumentPreviewSource,
  options: { signal?: AbortSignal | undefined; isNotFound?: ((error: unknown) => boolean) | undefined } = {},
): Promise<DocumentPreviewOutcome> {
  const { signal, isNotFound } = options;
  if (signal?.aborted) return { kind: 'cancelled' };
  const sourceType = nonBlank(source.contentType);
  if (!('getUrl' in source)) {
    const url = nonBlank(source.url);
    return url === null ? { kind: 'noDocument' } : openOutcome(url, sourceType);
  }
  try {
    const resolved = await source.getUrl(signal);
    if (signal?.aborted) return { kind: 'cancelled' };
    const url = nonBlank(typeof resolved === 'object' && resolved !== null ? resolved.url : resolved);
    if (url === null) return { kind: 'noDocument' };
    const resolvedType = typeof resolved === 'object' && resolved !== null ? nonBlank(resolved.contentType) : null;
    return openOutcome(url, resolvedType ?? sourceType);
  } catch (error) {
    if (signal?.aborted) return { kind: 'cancelled' };
    if (isNotFound?.(error) === true) return { kind: 'noDocument' };
    return { kind: 'failed', error };
  }
}
