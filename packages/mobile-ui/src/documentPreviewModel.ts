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

export type DocumentPreviewSource =
  | { url: string | null | undefined }
  | { getUrl: (signal?: AbortSignal) => Promise<string | null | undefined> };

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
  | { kind: 'open'; url: string }
  | { kind: 'noDocument' }
  | { kind: 'failed'; error: unknown }
  | { kind: 'cancelled' };

function nonBlank(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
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
  if (!('getUrl' in source)) {
    const url = nonBlank(source.url);
    return url === null ? { kind: 'noDocument' } : { kind: 'open', url };
  }
  try {
    const url = nonBlank(await source.getUrl(signal));
    if (signal?.aborted) return { kind: 'cancelled' };
    return url === null ? { kind: 'noDocument' } : { kind: 'open', url };
  } catch (error) {
    if (signal?.aborted) return { kind: 'cancelled' };
    if (isNotFound?.(error) === true) return { kind: 'noDocument' };
    return { kind: 'failed', error };
  }
}
