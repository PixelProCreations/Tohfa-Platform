/**
 * The admin side of the shared "Preview" button (DocumentPreviewButton +
 * useDocumentPreview in @tohfa/mobile-ui): the viewer's copy from the admin
 * catalogue, which API errors mean "no such file", the message a failed fetch
 * shows, and the adapters that turn a fresh API response into the URL to show.
 * React-free, so it runs in this plain-Node vitest; the hook and the button
 * are thin wrappers over these (utils/useAdminDocumentPreview.tsx).
 */
import { describe, expect, it } from 'vitest';
import type { Problem } from '@tohfa/shared-types';
// Relative import on purpose: @tohfa/mobile-ui's index pulls in React Native.
import { resolveDocumentPreview } from '../../../../../../packages/mobile-ui/src/documentPreviewModel';
import { ApiError, NetworkError } from '../../../shell/api/client';
import { ADMIN_ERROR_NETWORK } from '../api/errors';
import en from '../i18n/en.json';
import ta from '../i18n/ta.json';
import { t } from '../i18n';
import {
  ADMIN_DOCUMENT_PREVIEW_KEYS,
  adminDocumentPreviewFailedKey,
  adminDocumentViewerLabels,
  isAdminDocumentNotFound,
  readUrlOfDocType,
} from '../utils/documentPreview';

function apiError(status: number, code: string): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status, code } as Problem);
}

describe('admin document preview: catalogue', () => {
  it('every preview key has an English and a Tamil string', () => {
    const enCat = en as Record<string, string>;
    const taCat = ta as Record<string, string>;
    const keys = Object.values(ADMIN_DOCUMENT_PREVIEW_KEYS);
    expect(keys.length).toBeGreaterThan(15);
    expect(keys.filter((k) => typeof enCat[k] !== 'string' || enCat[k] === '')).toEqual([]);
    expect(keys.filter((k) => typeof taCat[k] !== 'string' || taCat[k] === '')).toEqual([]);
  });

  it('the visible button label is "Preview"', () => {
    expect(t(ADMIN_DOCUMENT_PREVIEW_KEYS.button)).toBe('Preview');
  });
});

describe('adminDocumentViewerLabels', () => {
  it('fills every DocumentViewer label from the admin catalogue, with the document title', () => {
    const labels = adminDocumentViewerLabels('INV-001');
    expect(labels.title).toBe('INV-001');
    expect(labels.close).toBe(t(ADMIN_DOCUMENT_PREVIEW_KEYS.close));
    expect(labels.externalBody).toBe(t(ADMIN_DOCUMENT_PREVIEW_KEYS.externalBody));
    expect(labels.openExternal).toBe(t(ADMIN_DOCUMENT_PREVIEW_KEYS.openExternal));
    expect(labels.loadFailed).toBe(t(ADMIN_DOCUMENT_PREVIEW_KEYS.loadFailed));
    expect(labels.retry).toBe(t(ADMIN_DOCUMENT_PREVIEW_KEYS.retry));
    expect(labels.loading).toBe(t(ADMIN_DOCUMENT_PREVIEW_KEYS.loading));
    expect(labels.openInAnotherApp).toBe(t(ADMIN_DOCUMENT_PREVIEW_KEYS.openInAnotherApp));
    expect(labels.imageDescription).toContain('INV-001');
    expect(labels.pageOf?.(2, 5)).toMatch(/2.*5/);
    for (const value of [labels.close, labels.externalBody, labels.openExternal, labels.loadFailed, labels.retry]) {
      expect(value).not.toMatch(/^admin\.documentPreview\./);
    }
  });
});

describe('isAdminDocumentNotFound', () => {
  it('a 404 from the admin API means the file is gone or not in scope', () => {
    expect(isAdminDocumentNotFound(apiError(404, 'NOT_FOUND'))).toBe(true);
  });

  it('anything else is a failure, not "no document"', () => {
    expect(isAdminDocumentNotFound(apiError(500, 'INTERNAL'))).toBe(false);
    expect(isAdminDocumentNotFound(apiError(403, 'FORBIDDEN'))).toBe(false);
    expect(isAdminDocumentNotFound(new NetworkError(new Error('offline')))).toBe(false);
    expect(isAdminDocumentNotFound(new Error('boom'))).toBe(false);
    expect(isAdminDocumentNotFound(undefined)).toBe(false);
  });

  it('with resolveDocumentPreview, a 404 while minting the URL resolves to noDocument', async () => {
    const outcome = await resolveDocumentPreview(
      { getUrl: () => Promise.reject(apiError(404, 'NOT_FOUND')) },
      { isNotFound: isAdminDocumentNotFound },
    );
    expect(outcome).toEqual({ kind: 'noDocument' });
  });
});

describe('adminDocumentPreviewFailedKey', () => {
  it('a known admin error code keeps its own message', () => {
    expect(adminDocumentPreviewFailedKey(apiError(409, 'CONFLICT'))).toBe('admin.error.CONFLICT');
    expect(adminDocumentPreviewFailedKey(new NetworkError(new Error('offline')))).toBe(ADMIN_ERROR_NETWORK);
  });

  it('an unknown failure says the document could not be loaded, not a generic error', () => {
    expect(adminDocumentPreviewFailedKey(new Error('boom'))).toBe(ADMIN_DOCUMENT_PREVIEW_KEYS.failedBody);
    expect(adminDocumentPreviewFailedKey(apiError(500, 'SOMETHING_NEW'))).toBe(ADMIN_DOCUMENT_PREVIEW_KEYS.failedBody);
  });
});

describe('readUrlOfDocType (bank proof from a fresh GET /admin/farmers/{id}/documents)', () => {
  const items = [
    { docType: 'CERTIFICATE', readUrl: 'https://x/cert.pdf?sig=1' },
    { docType: 'BANK_PROOF', readUrl: 'https://x/bank.jpg?sig=2' },
    { docType: 'BANK_PROOF', readUrl: 'https://x/bank-old.jpg?sig=3' },
  ];

  it('answers the first document of that type', () => {
    expect(readUrlOfDocType(items, 'BANK_PROOF')).toBe('https://x/bank.jpg?sig=2');
  });

  it('null when there is no such document, or it has no read URL', () => {
    expect(readUrlOfDocType(items, 'ID_PROOF')).toBeNull();
    expect(readUrlOfDocType([{ docType: 'BANK_PROOF', readUrl: null }], 'BANK_PROOF')).toBeNull();
    expect(readUrlOfDocType([], 'BANK_PROOF')).toBeNull();
  });
});
