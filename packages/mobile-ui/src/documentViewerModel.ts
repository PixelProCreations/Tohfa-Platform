/**
 * The decisions DocumentViewer makes, kept React-free and import-free (apart
 * from the equally pure documentKind) so apps/mobile's plain-Node vitest can
 * cover them: apps/mobile/src/roles/farmer/tests/documentViewerModel.test.ts.
 */
import { documentKind, isOpenableDocumentUrl } from './documentKind';

/**
 * - `image`: rendered in-app with <Image>.
 * - `pdf-inline`: downloaded to the app cache and rendered in-app with react-native-pdf.
 * - `external`: the "open in another app" panel (unknown type, a non-http(s)
 *   URL, or a build without the native PDF viewer).
 */
export type ViewerKind = 'image' | 'pdf-inline' | 'external';

export function viewerKindFor({
  url,
  contentType,
  inlinePdfAvailable,
}: {
  url: string;
  /** Optional MIME content type resolved by the API (used before URL extension fallback). */
  contentType?: string | null | undefined;
  /**
   * Whether this binary contains the native PDF viewer. False on an APK / IPA
   * built before react-native-pdf was added, where the JS bundle can still be
   * newer than the native code (Metro reload without a rebuild).
   */
  inlinePdfAvailable: boolean;
}): ViewerKind {
  // Never fetch a non-http(s) value in-app: the same allow-list that guards
  // the hand-off to another app (isOpenableDocumentUrl) guards the download.
  if (!isOpenableDocumentUrl(url)) return 'external';
  const kind = documentKind(url, contentType);
  if (kind === 'image') return 'image';
  if (kind === 'pdf' && inlinePdfAvailable) return 'pdf-inline';
  return 'external';
}

/** Letters, digits and dashes only: no separators, dots or URL characters. */
const SAFE_NONCE = /^[A-Za-z0-9-]+$/;

/**
 * Where a downloaded PDF is written. Named from a per-open nonce, never from
 * the signed URL, so the bearer token never lands in a file name, and every
 * open gets its own file that the viewer deletes when it closes.
 */
export function pdfCachePath(cacheDir: string, nonce: string): string {
  if (cacheDir === '') throw new Error('pdfCachePath: empty cache directory');
  if (!SAFE_NONCE.test(nonce)) throw new Error('pdfCachePath: unsafe nonce');
  const dir = cacheDir.endsWith('/') ? cacheDir.slice(0, -1) : cacheDir;
  return `${dir}/tohfa-document-${nonce}.pdf`;
}

/**
 * Only a 2xx body is a document. An expired signed URL answers 403 with an
 * XML / JSON error body; rendering that as a PDF would show a confusing
 * "corrupt file" instead of the retry state.
 */
export function isSuccessfulDownload(status: number | undefined): boolean {
  return typeof status === 'number' && status >= 200 && status < 300;
}
