/**
 * Invoice PDF presentation (BR-251's customer invoice, rendered by pdf/invoice-pdf.ts).
 *
 *  1. The date prints as a plain Indian-style `DD MMM YYYY` (e.g. `04 Dec 2026`), on the
 *     Asia/Kolkata calendar day, the same whatever the server's locale or time zone. It used to
 *     print the raw JS Date string (`Fri Dec 04 2026 00:00:00 GMT+0530 (India Standard Time)`),
 *     because node-postgres returns a `date` column as a JS Date.
 *  2. The rupee sign is a real `₹`. The built-in Helvetica (WinAnsi) has no U+20B9, so PDFKit
 *     wrote the low byte (0xB9 = `¹`). Amounts are now set in an embedded font that has the glyph.
 *
 * Text is read back with the shared pdfText helper, which decodes both WinAnsi text and the
 * embedded font's glyph codes (through its ToUnicode map), so these assertions see what a reader
 * of the PDF sees.
 */
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import { pdfText } from '../../test/pdfText.js';
import { formatInvoiceDate, renderInvoicePdf } from './pdf/invoice-pdf.js';
import type { InvoiceDetailResponse } from './invoices.schema.js';

function invoice(issueDate: unknown): InvoiceDetailResponse {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    invoiceNumber: 'TOH/2026-27/R/000042',
    invoiceType: 'SALE_RETAIL',
    orderId: null,
    purchaseOrderId: null,
    // node-postgres hands a `date` column back as a JS Date although the type says string.
    issueDate: issueDate as string,
    taxableAmount: '228.57' as Money,
    totalAmount: '240.00' as Money,
    gstApplicable: true,
    status: 'ISSUED' as InvoiceDetailResponse['status'],
    pdfUrl: null,
    placeOfSupply: '33-Tamil Nadu',
    billTo: null,
    cgst: '5.72' as Money,
    sgst: '5.71' as Money,
    igst: '0.00' as Money,
    gstInclusive: true,
    originalInvoiceId: null,
    originalInvoiceNumber: null,
    creditReason: null,
    paymentReference: null,
    lines: [
      { lineNo: 1, description: 'Carrot (GRADE_1)', hsnCode: '0706', qty: 2, unitPrice: '120.00' as Money, gstRate: 5, taxable: '228.57' as Money, tax: '11.43' as Money, total: '240.00' as Money, unit: 'kg' },
    ],
  };
}

describe('invoice PDF: date format and rupee sign', () => {
  it('formats the invoice date as DD MMM YYYY on the Asia/Kolkata calendar day', () => {
    // A bare calendar date (the spec's `format: date`) is taken as is.
    expect(formatInvoiceDate('2026-12-04')).toBe('04 Dec 2026');
    // node-postgres's Date for a `date` column: local midnight. On a UTC server that is 05:30 IST,
    // on an IST server it is 18:30 UTC the day before; both are 4 Dec in Asia/Kolkata.
    expect(formatInvoiceDate(new Date('2026-12-04T00:00:00.000Z'))).toBe('04 Dec 2026');
    expect(formatInvoiceDate(new Date('2026-12-03T18:30:00.000Z'))).toBe('04 Dec 2026');
    // An instant late in the UTC day is already the next day in India.
    expect(formatInvoiceDate(new Date('2026-12-04T19:00:00.000Z'))).toBe('05 Dec 2026');
    expect(formatInvoiceDate('2026-12-04T19:00:00.000Z')).toBe('05 Dec 2026');
    // Year and month boundaries.
    expect(formatInvoiceDate(new Date('2026-12-31T18:30:00.000Z'))).toBe('01 Jan 2027');
    expect(formatInvoiceDate('2027-02-09')).toBe('09 Feb 2027');
  });

  it('prints the date as DD MMM YYYY, never a raw JS Date string', async () => {
    const text = pdfText(await renderInvoicePdf({ invoice: invoice(new Date('2026-12-03T18:30:00.000Z')) }));
    expect(text).toContain('TOH/2026-27/R/000042'); // positive control: the PDF was decoded
    expect(text).toContain('Date: 04 Dec 2026');
    expect(text).not.toMatch(/GMT|Standard Time|00:00:00/);
  });

  it('prints amounts with a real ₹ sign, never the WinAnsi fallback ¹', async () => {
    const text = pdfText(await renderInvoicePdf({ invoice: invoice('2026-12-04') }));
    expect(text).toContain('₹ 240.00');
    expect(text).toContain('₹ 228.57');
    expect(text).not.toContain('¹');
    // The font is embedded (a subset), so the PDF does not depend on the reader having it.
    const raw = (await renderInvoicePdf({ invoice: invoice('2026-12-04') })).toString('latin1');
    expect(raw).toMatch(/\/FontFile2 \d+ 0 R/);
  });
});
