/**
 * The admin side of the shared "Preview" flow (DocumentPreviewButton +
 * useDocumentPreview in @tohfa/mobile-ui): the viewer's copy, which API errors
 * mean "no such file", and the message a failed fetch shows.
 *
 * Kept React-free so tests/document_preview_admin.test.ts covers it in plain
 * Node; ./useAdminDocumentPreview.tsx wires it into the hook and the button.
 * The type import below is erased at compile time, so this file never pulls
 * React Native in.
 */
import type { DocumentViewerLabels } from '@tohfa/mobile-ui';
import { ApiError } from '../../../shell/api/client';
import { adminErrorKey, ADMIN_ERROR_GENERIC } from '../api/errors';
import { t, type TranslationKey } from '../i18n';

export const ADMIN_DOCUMENT_PREVIEW_KEYS = {
  button: 'admin.documentPreview.button',
  a11y: 'admin.documentPreview.a11y',
  opening: 'admin.documentPreview.opening',
  close: 'admin.documentPreview.close',
  externalBody: 'admin.documentPreview.externalBody',
  openExternal: 'admin.documentPreview.openExternal',
  loadFailed: 'admin.documentPreview.loadFailed',
  retry: 'admin.documentPreview.retry',
  imageDescription: 'admin.documentPreview.imageDescription',
  loading: 'admin.documentPreview.loading',
  openInAnotherApp: 'admin.documentPreview.openInAnotherApp',
  pageOf: 'admin.documentPreview.pageOf',
  noDocumentTitle: 'admin.documentPreview.noDocument.title',
  noDocumentBody: 'admin.documentPreview.noDocument.body',
  failedTitle: 'admin.documentPreview.failed.title',
  failedBody: 'admin.documentPreview.failed.body',
  openFailedTitle: 'admin.documentPreview.openFailed.title',
  openFailedBody: 'admin.documentPreview.openFailed.body',
} as const satisfies Record<string, TranslationKey>;

const K = ADMIN_DOCUMENT_PREVIEW_KEYS;

/** The DocumentViewer's copy for a document with this header title. */
export function adminDocumentViewerLabels(title: string): DocumentViewerLabels {
  return {
    title,
    close: t(K.close),
    externalBody: t(K.externalBody),
    openExternal: t(K.openExternal),
    loadFailed: t(K.loadFailed),
    retry: t(K.retry),
    imageDescription: t(K.imageDescription, { title }),
    loading: t(K.loading),
    openInAnotherApp: t(K.openInAnotherApp),
    pageOf: (page, total) => t(K.pageOf, { page, total }),
  };
}

/**
 * A 404 from the admin API: the file was deleted, or the row is outside the
 * caller's scope (cross-scope reads are 404, never 403 — root CLAUDE.md 2.1).
 * Either way there is nothing to show, so the screen says "no document"
 * rather than "something went wrong".
 */
export function isAdminDocumentNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * The body of the "could not load" message: the admin catalogue's own string
 * for a known error code (network, conflict, ...), else a document-specific
 * "could not be loaded" instead of the generic error.
 */
export function adminDocumentPreviewFailedKey(error: unknown): TranslationKey {
  const key = adminErrorKey(error);
  return key === ADMIN_ERROR_GENERIC ? K.failedBody : key;
}

/**
 * The signed read URL of the first document of `docType` in a fresh document
 * list, or null when there is none (the Preview then says "no document").
 * Used where the list response is the only thing that mints the URL
 * (GET /admin/farmers/{id}/documents, 15-minute links): every tap re-reads the
 * list instead of reusing a URL that may have expired since the screen loaded.
 */
export function readUrlOfDocType(
  items: readonly { docType: string; readUrl: string | null }[],
  docType: string,
): string | null {
  return items.find((item) => item.docType === docType)?.readUrl ?? null;
}

// ---------------------------------------------------------------------------
// The farmer's document list (GET /admin/farmers/{id}/documents): which rows
// get a Preview, and the fresh URL a tap opens. The list is the only thing
// that mints a read URL, and it lives 15 minutes (BR-54c), so a tap re-reads
// the list (freshDocumentReadUrl) rather than reusing the screen's copy.
// ---------------------------------------------------------------------------

/**
 * Whether a document row gets a Preview button: only when the list minted a
 * read URL for it, i.e. a file exists. A row without one shows no button.
 */
export function hasDocumentFile(doc: { readUrl: string | null } | null | undefined): boolean {
  return typeof doc?.readUrl === 'string' && doc.readUrl !== '';
}

/** The read URL of the document with this id in a fresh list; null when it is gone or has no file. */
export function readUrlOfDocumentId(
  items: readonly { id: string; readUrl: string | null }[],
  id: string,
): string | null {
  const doc = items.find((item) => item.id === id);
  return hasDocumentFile(doc) ? (doc?.readUrl ?? null) : null;
}

/**
 * BR-215e: the signed read URL of the application document with this
 * documentKey in a fresh GET /admin/farmer-applications/{id}; null when the
 * document is gone or the server minted none (its fileUrl is not one of the
 * application's uploads). Never the document's `fileUrl`: that is the unsigned
 * public URL the storage read route refuses (BR-54c).
 */
export function readUrlOfApplicationDocument(
  items: readonly { documentKey: string; readUrl: string | null }[] | null | undefined,
  documentKey: string,
): string | null {
  const doc = items?.find((item) => item.documentKey === documentKey);
  return hasDocumentFile(doc) ? (doc?.readUrl ?? null) : null;
}

/**
 * The lab-report read URL of the plot with this id in a fresh soil-tests list
 * (GET /admin/farmers/{id}/soil-tests, 15-minute links, BR-248b); null when
 * the plot is gone or has no report.
 */
export function readUrlOfSoilPlot(
  items: readonly { plotId: string; labReport: { readUrl: string } | null }[],
  plotId: string,
): string | null {
  return items.find((item) => item.plotId === plotId)?.labReport?.readUrl ?? null;
}

/** The first document of `docType`: the one a per-type row ("Identity proof: on file") stands for. */
export function firstDocumentOfType<T extends { docType: string }>(
  items: readonly T[] | null | undefined,
  docType: string,
): T | undefined {
  return items?.find((item) => item.docType === docType);
}

/**
 * The farmer's CERTIFICATE document that has a file. There is no admin read
 * endpoint for a certification's own document (only the farmer's
 * GET /farmers/me/certifications/{id}/document, BR-142), so admin screens
 * preview this document-list row instead.
 */
export function certificateDocument<T extends { docType: string; readUrl: string | null }>(
  items: readonly T[] | null | undefined,
): T | undefined {
  return items?.find((item) => item.docType === 'CERTIFICATE' && hasDocumentFile(item));
}

/**
 * One tap's URL: re-read the document list (`reread`, e.g. listFarmerDocuments
 * bound to the farmer) and pick the URL from that fresh response. Used both as
 * a Preview's getUrl(signal) and before a Download's Linking.openURL. A failed
 * re-read rejects; it never falls back to the URL loaded with the screen.
 */
export async function freshDocumentReadUrl<T>(
  reread: (signal?: AbortSignal) => Promise<{ items: readonly T[] }>,
  pick: (items: readonly T[]) => string | null,
  signal?: AbortSignal,
): Promise<string | null> {
  const list = await reread(signal);
  return pick(list.items);
}
