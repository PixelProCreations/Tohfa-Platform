import type { DocumentViewerLabels } from '@tohfa/mobile-ui';
import { t as farmerT, type TranslationKey } from '../../../i18n/farmer';
import { ApiError, NetworkError } from '../../../shell/api/client';

/**
 * Farmer-side adapters for the shared "Preview" flow (useDocumentPreview /
 * DocumentPreviewButton in @tohfa/mobile-ui). React-free so the plain-Node
 * vitest covers it (tests/farmer_document_preview.test.ts). The same copy the
 * soil lab report's viewer uses (farmer.documentViewer.*).
 */

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

export function farmerDocumentViewerLabels(title: string, t: Translate = farmerT as Translate): DocumentViewerLabels {
  return {
    title,
    close: t('farmer.common.close'),
    externalBody: t('farmer.documentViewer.externalBody'),
    openExternal: t('farmer.documentViewer.openExternal'),
    loadFailed: t('farmer.documentViewer.loadFailed'),
    retry: t('farmer.common.retry'),
    imageDescription: t('farmer.documentViewer.imageDescription', { title }),
    loading: t('farmer.documentViewer.loading'),
    openInAnotherApp: t('farmer.documentViewer.openInAnotherApp'),
    pageOf: (page, total) => t('farmer.documentViewer.pageOf', { page, total }),
  };
}

/** A 404 from the read-URL endpoint means deleted / not the farmer's: "no document", not an error. */
export function isFarmerNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.problem.status === 404;
}

/** The dialog message for a failed Preview: offline gets its own hint; nothing raw is ever shown. */
export function previewFailureKey(error: unknown): TranslationKey {
  return error instanceof NetworkError ? 'farmer.documentPreview.offline' : 'farmer.documentPreview.failedBody';
}
