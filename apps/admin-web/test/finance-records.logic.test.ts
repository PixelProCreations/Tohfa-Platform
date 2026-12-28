/** Invoices, returns, and the transaction history merged from invoices, revenue and expenses. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { historyRows, invoiceActions, invoiceRow, invoiceTaxRows, returnReference, returnRow, returnsCounter, searchRows } from '../src/app/features/finance/finance-records.logic';
import type { ExpenseDto, InvoiceListItemDto, ReturnSummaryDto, RevenueItemDto } from '../src/app/features/finance/finance.types';

const invoice = (over: Partial<InvoiceListItemDto> = {}): InvoiceListItemDto => ({ id: 'i1', invoiceNumber: 'INV-1', invoiceType: 'SALE_B2B', issueDate: '2026-12-10', totalAmount: '500.00', status: 'ISSUED', ...over });
const sale = (over: Partial<RevenueItemDto> = {}): RevenueItemDto => ({ orderId: 'o1', channel: 'ONLINE', paymentMethod: 'UPI', paymentStatus: 'PAID', status: 'DELIVERED', totalAmount: '100.00', gstAmount: '0.00', placedAt: '2026-12-11T00:00:00Z', completedAt: '2026-12-12T04:00:00Z', warehouseId: 'w', ...over });
const expense = (over: Partial<ExpenseDto> = {}): ExpenseDto => ({ id: 'e1', warehouseId: null, categoryId: null, category: 'Transport', amount: '40.00', expenseDate: '2026-12-11', paymentMethod: null, vendor: null, description: null, status: 'REJECTED', recordedBy: 'u', createdAt: '2026-12-11T00:00:00Z', ...over });

describe('transaction history', () => {
  it('merges the three sources newest first by issue, completion and expense date', () => {
    const rows = historyRows([invoice(), invoice({ id: 'i2', issueDate: '2026-12-13' })], [sale()], [expense()]);
    assert.deepEqual(rows.map((r) => r.id), ['inv-i2', 'rev-o1', 'exp-e1', 'inv-i1']);
    assert.deepEqual(rows.map((r) => r.target), [
      { view: 'invoice', id: 'i2', from: 'history' },
      { view: 'sale', id: 'o1', from: 'history' },
      { view: 'expense', id: 'e1', from: 'history' },
      { view: 'invoice', id: 'i1', from: 'history' },
    ]);
  });

  it('words each kind as mobile does and never shows an order uuid as a number', () => {
    const [s, e, i] = historyRows([invoice()], [sale()], [expense()]);
    assert.equal(s?.title, 'Sale · —');
    assert.equal(e?.title, 'Expense · Transport');
    assert.equal(e?.badge, 'Rejected');
    assert.equal(e?.tone, 'err');
    assert.equal(i?.title, 'Invoice · INV-1');
    assert.equal(i?.lines[0], '10 Dec 2026 · B2B');
    assert.equal(i?.lines[3], 'Amount ₹500 · Updated by —');
    assert.ok(!JSON.stringify(s?.lines).includes('o1'));
  });

  it('is empty without rows and searches every line', () => {
    assert.deepEqual(historyRows([], [], []), []);
    const rows = historyRows([invoice()], [sale()], [expense()]);
    assert.deepEqual(searchRows(rows, ' transport ', (r) => [r.title, r.badge, ...r.lines]).map((r) => r.id), ['exp-e1']);
  });
});

describe('invoices', () => {
  it('offers the designed actions per status', () => {
    assert.deepEqual(invoiceActions('ISSUED'), ['Download', 'Details']);
    assert.deepEqual(invoiceActions('CANCELLED'), ['History']);
    assert.deepEqual(invoiceActions('DRAFT'), ['Details']);
    assert.deepEqual(invoiceActions('CREDIT_NOTED'), ['Details']);
  });

  it('BR-325: shows the buyer and the order number the row carries, else the dash', () => {
    assert.equal(invoiceRow(invoice({ buyerName: 'Hotel A', orderNumber: 'ORD-9' })).title, 'INV-1 · ORD-9');
    assert.equal(invoiceRow(invoice()).title, 'INV-1 · —');
    assert.equal(invoiceRow(invoice()).subtitle, '— · B2B · ₹500 · 10 Dec 2026');
  });

  it('lists only the taxes the invoice charges', () => {
    assert.deepEqual(invoiceTaxRows({ cgst: '2.50', sgst: '2.50', igst: '0.00' }).map((r) => [r.label, r.value]), [['CGST', '₹2.50'], ['SGST', '₹2.50']]);
    assert.deepEqual(invoiceTaxRows({ igst: '5.00' }).map((r) => r.label), ['IGST']);
  });
});

describe('returns', () => {
  const ret = (over: Partial<ReturnSummaryDto> = {}): ReturnSummaryDto => ({ id: '3f2c1a9e-0000-4000-8000-000000000001', orderId: 'o', customerId: 'c', warehouseId: 'w', status: 'PENDING', reason: 'Rotten', createdAt: '2026-12-01T05:00:00Z', ...over });

  it('labels every status; only a closed return reads "Details"', () => {
    const view = (status: string) => { const r = returnRow(ret({ status: status as ReturnSummaryDto['status'] })); return [r.status, r.action]; };
    assert.deepEqual(view('PENDING'), ['Pending review', 'Review']);
    assert.deepEqual(view('APPROVED'), ['Approved', 'Review']);
    assert.deepEqual(view('REFUND_PENDING_BANK'), ['Bank refund pending', 'Review']);
    assert.deepEqual(view('REFUNDED'), ['Refunded', 'Details']);
    assert.deepEqual(view('REJECTED'), ['Rejected', 'Details']);
    assert.deepEqual(view('LOST'), ['Unknown', 'Review']);
    assert.equal(returnReference(ret().id), 'RET-3F2C1A9E');
  });

  it('counts only a complete list', () => {
    assert.equal(returnsCounter([ret(), ret({ status: 'REFUNDED' })], true), '2 returns · 1 pending review');
    assert.equal(returnsCounter([ret()], false), '— returns · — pending review');
  });
});
