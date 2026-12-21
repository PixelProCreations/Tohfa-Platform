import { describe, expect, it } from 'vitest';
import { toInvoiceRow } from '../screens/warehouse/billing-invoices/mappers';
import type { InvoiceDto } from '../api/invoices';

const base = { id: '6a4597e9-c9d7-4070-b8bc-7e4949c5b6a8', invoiceNumber: 'TOH/2026-27/R/000004', invoiceType: 'SALE_RETAIL', status: 'ISSUED', totalAmount: '104.00' } as unknown as InvoiceDto;

describe('invoice issue date label', () => {
  it('reads a plain calendar day and the IST-midnight instant the server sends as the same IST day', () => {
    const a = toInvoiceRow({ ...base, issueDate: '2026-12-15' } as InvoiceDto).issueDateLabel;
    const b = toInvoiceRow({ ...base, issueDate: '2026-12-14T18:30:00.000Z' } as InvoiceDto).issueDateLabel;
    expect(b).toBe(a);
    expect(b).toMatch(/15/);
  });
  it('is the dash for something that is not a date', () => {
    const dash = toInvoiceRow({ ...base, issueDate: 'not a date' } as InvoiceDto).issueDateLabel;
    expect(dash).not.toMatch(/\d{4}/);
  });
});
