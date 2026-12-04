/**
 * Pure logic behind Returns, RMA & Refunds (designs 35 list, 34 detail). Run with `pnpm test:unit`.
 *
 * The API enforces BR-61 independently; these tests pin the client-side mirror so the screen never
 * offers a decision the server would refuse.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_RETURN_FILTER,
  canDecide,
  decideReturn,
  detailFromRow,
  filterReturns,
  returnKpis,
  type ReturnRow,
} from '../src/app/features/returns/returns.logic';
import { MOCK_DEFAULT_RETURN_DETAIL, MOCK_RETURNS, mockExtras } from '../src/app/features/returns/returns.mock';
import { paginate } from '../src/app/features/invoices/invoices.logic';

function row(partial: Partial<ReturnRow>): ReturnRow {
  return {
    id: 'RMA-9999',
    saleId: 'SO-9999',
    customerName: 'Test Buyer',
    channel: 'ONLINE',
    product: 'Tomato',
    qtyKg: 2,
    refundPaise: 20_000,
    requestDate: '2026-11-01',
    status: 'PENDING_REVIEW',
    warehouseId: 'wh-coonoor',
    ...partial,
  };
}

describe('KPI tiles', () => {
  it('BR-154b: matches design 35: 24 total / 4 pending / 12 approved / ₹8,450 refunded / 3 rejected', () => {
    assert.deepEqual(returnKpis(MOCK_RETURNS), {
      total: 24,
      pendingReview: 4,
      approved: 12,
      refundedPaise: 845_000,
      rejected: 3,
    });
  });

  it('Refunded sums only money actually refunded, in integer paise', () => {
    const k = returnKpis([
      row({ status: 'REFUNDED', refundPaise: 32_000 }),
      row({ status: 'APPROVED_REFUNDED', refundPaise: 25_000 }),
      row({ status: 'APPROVED', refundPaise: 99_900 }),
      row({ status: 'PROCESSING', refundPaise: 99_900 }),
    ]);
    assert.equal(k.refundedPaise, 57_000);
    assert.equal(k.approved, 3);
  });
});

describe('filters and paging', () => {
  it('BR-154a: search matches RMA id, sale id, customer and product', () => {
    const ids = (q: string): string[] => filterReturns(MOCK_RETURNS, { ...EMPTY_RETURN_FILTER, query: q }).map((r) => r.id);
    assert.deepEqual(ids('rma-0005'), ['RMA-0005']);
    assert.deepEqual(ids('SO-0013'), ['RMA-0006']);
    assert.deepEqual(ids('blue hills'), ['RMA-0007']);
    assert.ok(ids('beans').includes('RMA-0002'));
  });

  it('BR-154a: filters by warehouse, status, channel and month', () => {
    assert.ok(filterReturns(MOCK_RETURNS, { ...EMPTY_RETURN_FILTER, warehouseId: 'wh-ooty' }).every((r) => r.warehouseId === 'wh-ooty'));
    assert.equal(filterReturns(MOCK_RETURNS, { ...EMPTY_RETURN_FILTER, status: 'PENDING_REVIEW' }).length, 4);
    assert.ok(filterReturns(MOCK_RETURNS, { ...EMPTY_RETURN_FILTER, channel: 'B2B' }).every((r) => r.channel === 'B2B'));
    assert.ok(filterReturns(MOCK_RETURNS, { ...EMPTY_RETURN_FILTER, month: '2026-11' }).every((r) => r.requestDate.startsWith('2026-11')));
  });

  it('the first page is the ten design rows in design order', () => {
    assert.deepEqual(
      paginate(MOCK_RETURNS, 1, 10).map((r) => r.id),
      ['RMA-0002', 'RMA-0004', 'RMA-0003', 'RMA-0005', 'RMA-0006', 'RMA-0007', 'RMA-0008', 'RMA-0009', 'RMA-0010', 'RMA-0011'],
    );
  });
});

describe('decisions', () => {
  it('BR-61: a return under review can be approved or rejected', () => {
    assert.equal(decideReturn('PENDING_REVIEW', 'approve'), 'APPROVED');
    assert.equal(decideReturn('PENDING_REVIEW', 'reject'), 'REJECTED');
    assert.equal(canDecide('PENDING_REVIEW'), true);
  });

  it('BR-61: once decided, a return cannot be decided again (refunded at most once)', () => {
    for (const s of ['APPROVED', 'APPROVED_REFUNDED', 'REFUNDED', 'PROCESSING', 'REJECTED'] as const) {
      assert.equal(canDecide(s), false, s);
      assert.throws(() => decideReturn(s, 'approve'), /INVALID_STATE_TRANSITION/);
      assert.throws(() => decideReturn(s, 'reject'), /INVALID_STATE_TRANSITION/);
    }
  });
});

describe('detail', () => {
  it('the default detail is design 34: RMA-2026-00125, 5 KG at ₹100/KG = ₹500, 2 KG returned', () => {
    const d = MOCK_DEFAULT_RETURN_DETAIL;
    assert.equal(d.rmaId, 'RMA-2026-00125');
    assert.equal(d.status, 'PENDING_REVIEW');
    assert.equal(d.unitPricePaise * d.purchasedKg, d.lineTotalPaise);
    assert.equal(d.lineTotalPaise, 50_000);
    assert.equal(d.returnQtyKg, 2);
    assert.equal(d.timeline.length, 4);
  });

  it('a list row maps to a detail carrying its own ids, product and status', () => {
    const r = MOCK_RETURNS[0];
    assert.ok(r);
    const d = detailFromRow(r, mockExtras(r));
    assert.equal(d.rmaId, r.id);
    assert.equal(d.orderId, r.saleId);
    assert.equal(d.product, r.product);
    assert.equal(d.status, r.status);
    assert.equal(d.returnQtyKg, r.qtyKg);
    assert.equal(d.unitPricePaise * d.purchasedKg, d.lineTotalPaise);
  });
});
