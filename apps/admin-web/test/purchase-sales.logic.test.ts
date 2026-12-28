/** Purchase & Sales mapping (purchase-sales.logic.ts). Run with `pnpm test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DASH,
  RECEIVED_STATUS_QUERY_VALUE,
  isValidRejectReason,
  parseCursorPage,
  purchaseOrderQueryParams,
  receiptProgressLabel,
  rejectPayoutBody,
  salesOrderQueryParams,
  searchParam,
  toPurchaseOrderDetail,
  toPurchaseOrderRow,
  toSalesOrderDetail,
  toSalesOrderRow,
} from '../src/app/features/purchase-sales/purchase-sales.logic';

const po = {
  id: 'p1',
  poNumber: 'PO-2026-004412',
  farmerId: 'f1',
  warehouseId: 'w1',
  grade: 'GRADE_1',
  quantityKg: '12.5',
  pricePerKg: '45.50',
  totalAmount: '568.75',
  status: 'PARTIALLY_RECEIVED',
  issuedAt: '2026-09-24T05:00:00Z',
  cropName: 'Carrot',
  farmerName: 'Ravi',
};

describe('query builders', () => {
  it('drops blanks, trims q and clamps limit', () => {
    const p = purchaseOrderQueryParams({ q: '  okra ', status: 'ISSUED', from: '2026-09-01' }, { limit: 500, cursor: 'c' });
    assert.deepEqual(p, { cursor: 'c', limit: '100', status: 'ISSUED', q: 'okra', from: '2026-09-01' });
    assert.equal(searchParam('   '), undefined);
    assert.equal(searchParam('x'.repeat(150))?.length, 100);
  });
  it('sends the server enum name for the Received filter', () => {
    assert.equal(RECEIVED_STATUS_QUERY_VALUE, 'FULLY_RECEIVED');
    assert.equal(purchaseOrderQueryParams({ status: 'RECEIVED' }).status, 'FULLY_RECEIVED');
    assert.equal(purchaseOrderQueryParams({ status: 'ISSUED' }).status, 'ISSUED');
  });
  it('drops a `to` before `from`', () => {
    assert.equal(purchaseOrderQueryParams({ from: '2026-09-10', to: '2026-09-01' }).to, undefined);
  });
  it('builds order params', () => {
    assert.deepEqual(salesOrderQueryParams({ channel: 'B2B', deliveryDate: '2026-09-24', q: 'SO-1' }, { limit: 50 }), {
      limit: '50',
      channel: 'B2B',
      deliveryDate: '2026-09-24',
      q: 'SO-1',
    });
  });
});

describe('purchase order mapping', () => {
  it('maps a row through integer paise and grams', () => {
    const r = toPurchaseOrderRow(po);
    assert.equal(r.totalPaise, 56875);
    assert.equal(r.pricePerKgPaise, 4550);
    assert.equal(r.quantityGrams, 12500);
    assert.equal(r.quantityLabel, '12.5 kg');
    assert.equal(r.produce, 'Carrot, Grade 1');
    assert.equal(r.statusLabel, 'Partially received');
    assert.equal(r.receiptStatusLabel, 'Partial');
  });
  it('shows the dash for a non-Money total and a missing crop', () => {
    const r = toPurchaseOrderRow({ ...po, totalAmount: '568.7500001', cropName: null, farmerName: null });
    assert.equal(r.totalPaise, null);
    assert.equal(r.totalLabel, DASH);
    assert.equal(r.produce, DASH);
    assert.equal(r.farmerName, DASH);
  });
  it('maps detail receipts and sums received kg when the server omits it', () => {
    const d = toPurchaseOrderDetail({
      ...po,
      goodsReceipts: [
        { id: 'g1', grnNumber: 'GRN-1', purchaseOrderId: 'p1', warehouseId: 'w1', grossQtyKg: '5', acceptedQtyKg: '4.5', status: 'ACCEPTED', receivedAt: '2026-09-25T05:00:00Z', shortfallQtyKg: '0.5', shortfallReason: 'TRANSIT_LOSS' },
      ],
    });
    assert.equal(d.receipts[0]?.statusLabel, 'Accepted');
    assert.equal(d.receipts[0]?.shortfallLabel, '0.5 kg');
    assert.equal(d.receivedLabel, '4.5 kg');
    assert.equal(d.payoutId, null);
    assert.equal(receiptProgressLabel('ISSUED'), 'Not received');
  });
});

describe('sales order mapping', () => {
  it('maps a summary row', () => {
    const r = toSalesOrderRow({ id: 'o1', orderNumber: 'SO-1', status: 'OUT_FOR_DELIVERY', channel: 'HORECA', totalAmount: '1200.00', placedAt: '2026-09-24T05:00:00Z', customerName: null, fulfillmentType: 'HOME_DELIVERY', paymentStatus: 'PARTIALLY_PAID' });
    assert.equal(r.totalPaise, 120000);
    assert.equal(r.totalLabel, '₹1,200');
    assert.equal(r.statusLabel, 'Out For Delivery');
    assert.equal(r.channelLabel, 'HORECA');
    assert.equal(r.customerName, DASH);
    assert.equal(r.paymentStatusLabel, 'Partially Paid');
  });
  it('maps a detail with invoice and lines', () => {
    const d = toSalesOrderDetail({
      id: 'o1', orderNumber: 'SO-1', channel: 'ONLINE', status: 'DELIVERED', fulfilmentType: 'DELIVERY', paymentMethod: 'UPI', paymentStatus: 'PAID',
      warehouse: { id: 'w1', name: 'Coonoor' },
      buyer: { kind: 'WALK_IN', customerId: null, customerCode: null, name: 'Asha', mobileMasked: '******1234' },
      items: [{ productId: 'c1', name: 'Carrot', grade: 'GRADE_2', qtyKg: '2', unitPrice: '40.00', gstRate: '5', gstAmount: '4.00', lineTotal: '84.00' }],
      totals: { subtotal: '80.00', deliveryFee: '0.00', discount: '0.00', gst: '4.00', total: '84.00' },
      invoice: { id: 'i1', invoiceNumber: 'INV-1', status: 'ISSUED' },
      fulfilment: { deliveryDate: '2026-09-24', deliverySlot: 'MORNING_8_12', otpRequired: true, otpVerifiedAt: null },
      timeline: [{ fromStatus: null, toStatus: 'CONFIRMED', at: '2026-09-24T05:00:00Z' }],
      placedAt: '2026-09-24T05:00:00Z', packedAt: null, completedAt: null, cancelledAt: null,
    });
    assert.equal(d.totalPaise, 8400);
    assert.equal(d.lines[0]?.lineTotalLabel, '₹84');
    assert.equal(d.lines[0]?.grade, 'Grade 2');
    assert.equal(d.invoice?.id, 'i1');
    assert.equal(d.deliverySlotLabel, 'Morning 8 12');
    assert.equal(d.otpVerified, false);
    assert.equal(d.packedLabel, DASH);
  });
});

describe('paging and payout helpers', () => {
  it('parses a cursor page or rejects a malformed body', () => {
    assert.deepEqual(parseCursorPage({ items: [1], page: { nextCursor: 'n', hasMore: true } }), { items: [1], page: { nextCursor: 'n', hasMore: true } });
    assert.equal(parseCursorPage({ items: 1 }), undefined);
  });
  it('validates and trims a reject reason (5-500)', () => {
    assert.equal(isValidRejectReason(' abcd '), false);
    assert.equal(isValidRejectReason('valid reason'), true);
    assert.deepEqual(rejectPayoutBody('  valid reason '), { reason: 'valid reason' });
  });
});
