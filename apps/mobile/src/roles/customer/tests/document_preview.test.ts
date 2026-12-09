/** Customer document preview helper: viewer copy comes from the customer catalogue; 404 means "no document". */
import { describe, it, expect } from 'vitest';
import { ApiError } from '../../../shell/api/client';
import { customerDocumentViewerLabels, isCustomerNotFound } from '../utils/documentPreview';
import { setLocale } from '../../../i18n/customer';
import en from '../../../i18n/customer.orders.en.json';
import ta from '../../../i18n/customer.orders.ta.json';

const problem = (status: number) =>
  new ApiError({ type: 'about:blank', title: 't', status, code: 'NOT_FOUND' } as never);

describe('customerDocumentViewerLabels', () => {
  it('maps every viewer label to the customer catalogue', () => {
    setLocale('en');
    const labels = customerDocumentViewerLabels('Invoice');
    expect(labels.title).toBe('Invoice');
    expect(labels.close).toBe('Close');
    expect(labels.retry).toBe('Retry');
    expect(labels.imageDescription).toContain('Invoice');
    expect(labels.externalBody.length).toBeGreaterThan(0);
    expect(labels.openExternal.length).toBeGreaterThan(0);
    expect(labels.loadFailed.length).toBeGreaterThan(0);
    expect(labels.loading).toBeTruthy();
    expect(labels.openInAnotherApp).toBeTruthy();
    expect(labels.pageOf?.(2, 5)).toBe('Page 2 of 5');
  });

  it('has Tamil copy for every documentPreview key', () => {
    const keys = Object.keys(en).filter((k) => k.startsWith('customer.documentPreview.'));
    expect(keys.length).toBeGreaterThan(10);
    for (const k of keys) expect(Object.keys(ta)).toContain(k);
  });
});

describe('isCustomerNotFound', () => {
  it('is true only for an ApiError with status 404', () => {
    expect(isCustomerNotFound(problem(404))).toBe(true);
    expect(isCustomerNotFound(problem(500))).toBe(false);
    expect(isCustomerNotFound(new Error('x'))).toBe(false);
    expect(isCustomerNotFound(null)).toBe(false);
  });
});
