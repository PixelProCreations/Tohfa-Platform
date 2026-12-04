/**
 * Pure logic behind Invoices & GST Billing (design 33.png). Run with `pnpm test:unit`.
 *
 * The API computes GST independently (BR-98); these tests pin the client-side mirror so the screen
 * never shows a tax split that does not add up in integer paise.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_INVOICE_FILTER,
  cancelInvoice,
  filterInvoices,
  formatRupees,
  gstSplit,
  invoiceFile,
  invoiceKpis,
  issueInvoice,
  monthOptions,
  nextInvoiceNumber,
  paginate,
  splitCgstSgst,
  taxSplit,
  type InvoiceRow,
} from '../src/app/features/invoices/invoices.logic';
import { MOCK_GST_RATE_PERCENT, MOCK_HOME_STATE_CODE, MOCK_INVOICES } from '../src/app/features/invoices/invoices.mock';
import { INVOICES_STRINGS } from '../src/app/features/invoices/invoices.strings';

function row(partial: Partial<InvoiceRow>): InvoiceRow {
  return {
    id: 'inv-x',
    invoiceNumber: 'INV-2026-0099',
    salesOrder: 'SO-0099',
    customerName: 'Test Buyer',
    gstin: null,
    channel: 'ONLINE',
    customerType: 'RETAIL',
    invoiceDate: '2026-10-01',
    taxablePaise: 10_000,
    gstPaise: 1_800,
    totalPaise: 11_800,
    status: 'ISSUED',
    cancelReason: null,
    warehouse: 'Coonoor Warehouse',
    history: [],
    ...partial,
  };
}

describe('GST split (integer paise)', () => {
  it('BR-98b: GST rounds half up on integer paise and total = taxable + GST', () => {
    assert.deepEqual(gstSplit(1_999, 5), { gstPaise: 100, totalPaise: 2_099 });
    assert.deepEqual(gstSplit(1_990, 5), { gstPaise: 100, totalPaise: 2_090 });
    assert.deepEqual(gstSplit(1_989, 5), { gstPaise: 99, totalPaise: 2_088 });
  });

  it('BR-98a: a rate of 0 leaves the total equal to the taxable amount', () => {
    assert.deepEqual(gstSplit(740_000, 0), { gstPaise: 0, totalPaise: 740_000 });
  });

  it('BR-98e: 18% of ₹7,280.00 is ₹1,310.40 and the total ₹8,590.40, all integers', () => {
    const split = gstSplit(728_000, 18);
    assert.deepEqual(split, { gstPaise: 131_040, totalPaise: 859_040 });
    assert.ok(Number.isInteger(split.gstPaise) && Number.isInteger(split.totalPaise));
  });

  it('BR-98e: every mock invoice satisfies gst = round(taxable × rate) and total = taxable + gst', () => {
    for (const inv of MOCK_INVOICES) {
      const split = gstSplit(inv.taxablePaise, MOCK_GST_RATE_PERCENT);
      assert.equal(inv.gstPaise, split.gstPaise, `${inv.id} GST`);
      assert.equal(inv.totalPaise, split.totalPaise, `${inv.id} total`);
    }
  });

  it('CGST and SGST halves always sum back to the GST exactly (odd paise included)', () => {
    assert.deepEqual(splitCgstSgst(2_521), { cgstPaise: 1_261, sgstPaise: 1_260 });
    assert.deepEqual(splitCgstSgst(131_040), { cgstPaise: 65_520, sgstPaise: 65_520 });
  });

  it('an out-of-state buyer GSTIN is inter-state (IGST); same state or no GSTIN is CGST + SGST', () => {
    assert.deepEqual(taxSplit('29AAECC3456H1Z4', 511_200, '33'), { kind: 'INTER', igstPaise: 511_200 });
    assert.deepEqual(taxSplit('33AABCD1234F1Z5', 133_200, '33'), { kind: 'INTRA', cgstPaise: 66_600, sgstPaise: 66_600 });
    assert.deepEqual(taxSplit(null, 2_520, '33'), { kind: 'INTRA', cgstPaise: 1_260, sgstPaise: 1_260 });
  });

  it('rejects a non-integer taxable amount (money is never a float)', () => {
    assert.throws(() => gstSplit(10.5, 18));
  });
});

describe('formatRupees', () => {
  it('uses Indian grouping, with or without paise', () => {
    assert.equal(formatRupees(28_460_000), '₹2,84,600.00');
    assert.equal(formatRupees(28_460_000, { whole: true }), '₹2,84,600');
    assert.equal(formatRupees(2_520), '₹25.20');
    assert.equal(formatRupees(2_520, { whole: true }), '₹25.20');
  });
});

describe('KPI tiles', () => {
  it('matches design 33: 24 / 16 issued / 5 draft / 3 cancelled / ₹2,84,600', () => {
    const k = invoiceKpis(MOCK_INVOICES);
    assert.deepEqual(k, { total: 24, issued: 16, draft: 5, cancelled: 3, valuePaise: 28_460_000 });
  });

  it('Total Invoice Value excludes cancelled invoices', () => {
    const k = invoiceKpis([row({ totalPaise: 100 }), row({ status: 'CANCELLED', totalPaise: 50 })]);
    assert.equal(k.valuePaise, 100);
  });
});

describe('filters and paging', () => {
  it('BR-154a: search matches invoice number, sales order and customer, case-insensitively', () => {
    assert.deepEqual(filterInvoices(MOCK_INVOICES, { ...EMPTY_INVOICE_FILTER, query: 'inv-2026-0004' }).map((r) => r.invoiceNumber), ['INV-2026-0004']);
    assert.deepEqual(filterInvoices(MOCK_INVOICES, { ...EMPTY_INVOICE_FILTER, query: 'so-0004' }).map((r) => r.customerName), ['Demo Hotel Pvt Ltd']);
    assert.equal(filterInvoices(MOCK_INVOICES, { ...EMPTY_INVOICE_FILTER, query: 'blue hills' }).length, 1);
  });

  it('filters by status, channel, customer type and month', () => {
    assert.equal(filterInvoices(MOCK_INVOICES, { ...EMPTY_INVOICE_FILTER, status: 'DRAFT' }).length, 5);
    assert.ok(filterInvoices(MOCK_INVOICES, { ...EMPTY_INVOICE_FILTER, channel: 'HORECA' }).every((r) => r.channel === 'HORECA'));
    assert.ok(filterInvoices(MOCK_INVOICES, { ...EMPTY_INVOICE_FILTER, customerType: 'B2B' }).every((r) => r.customerType === 'B2B'));
    const oct = filterInvoices(MOCK_INVOICES, { ...EMPTY_INVOICE_FILTER, month: '2026-10' });
    assert.equal(oct.length, 10);
  });

  it('pages ten at a time: 24 invoices are 3 pages, the first page is the design rows', () => {
    const first = paginate(MOCK_INVOICES, 1, 10);
    assert.equal(first.length, 10);
    assert.equal(first[0]?.invoiceNumber, 'INV-2026-0001');
    assert.equal(first[9]?.invoiceNumber, 'INV-2026-0010');
    assert.equal(paginate(MOCK_INVOICES, 3, 10).length, 4);
    assert.equal(paginate(MOCK_INVOICES, 9, 10).length, 4, 'clamps to the last page');
  });

  it('lists months newest first', () => {
    assert.deepEqual(monthOptions(MOCK_INVOICES), ['2026-10', '2026-09']);
  });
});

describe('status transitions', () => {
  it('BR-98g: issuing a draft takes the next gap-free number', () => {
    assert.equal(nextInvoiceNumber(['INV-2026-0001', 'INV-2026-0019', null]), 'INV-2026-0020');
    const issued = issueInvoice(row({ status: 'DRAFT', invoiceNumber: null }), 'INV-2026-0020', '2026-12-02T10:00');
    assert.equal(issued.status, 'ISSUED');
    assert.equal(issued.invoiceNumber, 'INV-2026-0020');
    assert.equal(issued.history.at(-1)?.kind, 'ISSUED');
  });

  it('only a draft can be issued and only an issued invoice can be cancelled, with a reason', () => {
    assert.throws(() => issueInvoice(row({ status: 'ISSUED' }), 'INV-2026-0020', '2026-12-02T10:00'));
    assert.throws(() => cancelInvoice(row({ status: 'DRAFT' }), 'x', '2026-12-02T10:00'));
    assert.throws(() => cancelInvoice(row({ status: 'ISSUED' }), '   ', '2026-12-02T10:00'));
    const c = cancelInvoice(row({ status: 'ISSUED' }), 'Wrong GSTIN', '2026-12-02T10:00');
    assert.equal(c.status, 'CANCELLED');
    assert.equal(c.cancelReason, 'Wrong GSTIN');
  });
});

describe('download file', () => {
  it('BR-16b: names TOHFA as seller, carries the tax split and no farm data', () => {
    const inv = MOCK_INVOICES.find((r) => r.invoiceNumber === 'INV-2026-0009');
    assert.ok(inv);
    const text = invoiceFile(inv, MOCK_GST_RATE_PERCENT, MOCK_HOME_STATE_CODE, INVOICES_STRINGS.SELLER, INVOICES_STRINGS.FILE);
    assert.match(text, /Seller,TOHFA/);
    assert.match(text, /Taxable Amount,7280\.00/);
    assert.match(text, /CGST \(9%\),655\.20/);
    assert.match(text, /SGST \(9%\),655\.20/);
    assert.match(text, /Total Amount,8590\.40/);
    assert.doesNotMatch(text, /farm/i);
  });
});
