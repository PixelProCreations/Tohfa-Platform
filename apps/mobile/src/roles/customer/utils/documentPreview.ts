/**
 * Customer copy and error mapping for the shared in-app document viewer
 * (`useDocumentPreview` from @tohfa/mobile-ui).
 *
 * BR-16: only the customer's OWN documents (invoices, own uploads) are ever
 * previewed from this app. Nothing farm-related (FMB, certificates, farm
 * names) belongs behind a customer Preview button.
 */
import type { DocumentViewerLabels } from '@tohfa/mobile-ui';
import { ApiError } from '../../../shell/api/client';
import { t } from '../../../i18n/customer';

export function customerDocumentViewerLabels(title: string): DocumentViewerLabels {
  return {
    title,
    close: t('customer.common.close'),
    externalBody: t('customer.documentPreview.externalBody'),
    openExternal: t('customer.documentPreview.openExternal'),
    loadFailed: t('customer.documentPreview.loadFailed'),
    retry: t('customer.documentPreview.retry'),
    imageDescription: t('customer.documentPreview.imageDescription', { title }),
    loading: t('customer.documentPreview.loading'),
    openInAnotherApp: t('customer.documentPreview.openInAnotherApp'),
    pageOf: (page, total) => t('customer.documentPreview.pageOf', { page, total }),
  };
}

/** A 404 from the document endpoint means "no such document" (deleted / not yours), not a failure. */
export function isCustomerNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}
