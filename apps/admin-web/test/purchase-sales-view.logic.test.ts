/** Purchase & Sales screen helpers (purchase-sales-view.logic.ts). Run with `pnpm test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  hasPayoutView,
  isDateRangeValid,
  parseOrderSummary,
  pickReceipt,
  purchaseActivity,
  salesKpis,
  tabFromParam,
  toneClass,
  warehouseName,
} from '../src/app/features/purchase-sales/purchase-sales-view.logic';
import { DASH, toPurchaseOrderDetail, type PurchaseOrderDetailDto } from '../src/app/features/purchase-sales/purchase-sales.logic';

const receipt = (id: string) => ({
  id,
  grnNumber: `GRN-${id}`,
  purchaseOrderId: 'p1',
  warehouseId: 'w1',
  grossQtyKg: '10',
  status: 'ACCEPTED' as const,
  receivedAt: '2026-09-25T05:00:00Z',
});
const po: PurchaseOrderDetailDto = {
  id: 'p1',
  poNumber: 'PO-1',
  farmerId: 'f1',
  warehouseId: 'w1',
  quantityKg: '20',
  pricePerKg: '45.50',
  totalAmount: '910.00',
  status: 'RECEIVED',
  issuedAt: '2026-09-24T05:00:00Z',
  goodsReceipts: [receipt('a'), receipt('b')],
};

describe('purchase-sales view helpers', () => {
  it('opens Sales only with the permission; the old tab=All link is Purchase', () => {
    assert.equal(tabFromParam('Sales', true), 'Sales');
    assert.equal(tabFromParam('Sales', false), 'Purchase');
    assert.equal(tabFromParam('All', true), 'Purchase');
    assert.equal(tabFromParam(undefined, true), 'Purchase');
  });

  it('refuses a range that ends before it starts, and allows open ends', () => {
    assert.equal(isDateRangeValid('2026-10-02', '2026-10-01'), false);
    assert.equal(isDateRangeValid('2026-10-01', '2026-10-01'), true);
    assert.equal(isDateRangeValid('', '2026-10-01'), true);
  });

  it('names a warehouse, or shows the dash', () => {
    const names = new Map([['w1', 'Ooty']]);
    assert.equal(warehouseName('w1', names), 'Ooty');
    assert.equal(warehouseName('w2', names), DASH);
    assert.equal(warehouseName(null, names), DASH);
  });

  it('maps tones to the pill classes and offers payout only when received', () => {
    assert.equal(toneClass('red'), 'status-cancelled');
    assert.equal(hasPayoutView('RECEIVED'), true);
    assert.equal(hasPayoutView('PARTIALLY_RECEIVED'), false);
  });

  it('parses the summary and rejects a malformed body', () => {
    assert.deepEqual(parseOrderSummary({ total: 3, byStatus: { CONFIRMED: 2, PACKED: 'x' }, byWarehouse: [] }), {
      total: 3,
      byStatus: { CONFIRMED: 2 },
    });
    assert.equal(parseOrderSummary({ total: '3', byStatus: {} }), undefined);
    assert.equal(parseOrderSummary(null), undefined);
  });

  it('shows real counts, zero for an omitted status, and the dash when nothing loaded', () => {
    const loaded = salesKpis({ total: 3, byStatus: { CONFIRMED: 2 } }, 'All');
    assert.deepEqual(loaded.map((k) => k.value), ['3', '2', '0', '0']);
    assert.ok(salesKpis(null, 'All').every((k) => k.value === DASH));
  });

  it('lists dated events and picks a receipt', () => {
    const d = toPurchaseOrderDetail(po);
    assert.deepEqual(purchaseActivity(d).map((e) => [e.kind, e.ref]), [
      ['issued', 'PO-1'],
      ['receipt', 'GRN-a'],
      ['receipt', 'GRN-b'],
    ]);
    assert.equal(pickReceipt(d.receipts, 'b')?.id, 'b');
    assert.equal(pickReceipt(d.receipts, null)?.id, 'a');
    assert.equal(pickReceipt([], null), null);
  });
});
