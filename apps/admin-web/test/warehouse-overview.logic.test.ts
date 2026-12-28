/**
 * Pure logic of the Warehouses overview figures (six KPIs, per-warehouse figures), aligned with the
 * Super Admin mobile Warehouse Overview. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  availableText,
  batchFigures,
  countText,
  kpiFigures,
  pageCount,
  pageCountText,
  sourceStatus,
  sumBatches,
  type BatchFigures,
  type Fetched,
  type OverviewLike,
} from '../src/app/features/warehouses/warehouse-overview.logic';

const ok = <T>(data: T): Fetched<T> => ({ status: 'ok', data });
const LOADING = { status: 'loading' } as const;
const FAILED = { status: 'failed' } as const;
const OFF = { status: 'off' } as const;

const OVERVIEW: OverviewLike = {
  warehouses: [
    { warehouseId: 'a', availableQtyKg: '1200.100' },
    { warehouseId: 'b', availableQtyKg: '0.200' },
  ],
  lowStockCount: 5,
  unreconciledVerificationCount: 3,
  varianceUnreconciledVerificationCount: 0,
};

const bf = (batches: number, more = false): BatchFigures => ({
  batches: { count: batches, more },
  products: { count: 1, more },
});

describe('warehouse overview logic', () => {
  it('BR-116: builds the six KPIs from the overview, transfer total and batch count', () => {
    assert.deepEqual(kpiFigures(ok(OVERVIEW), ok(2), ok({ count: 41, more: false })), {
      totalAvailable: '1,200.3 kg',
      batches: '41',
      lowStock: '5',
      pendingVerification: '3',
      inTransit: '2',
      discrepancies: '0',
    });
  });

  it('BR-116: a null threshold count is a dash, never 0', () => {
    assert.equal(kpiFigures(ok({ ...OVERVIEW, lowStockCount: null }), ok(0), ok({ count: 0, more: false })).lowStock, '—');
  });

  it('one unreadable stock figure makes the total a dash rather than a short sum', () => {
    const bad = { ...OVERVIEW, warehouses: [...OVERVIEW.warehouses, { warehouseId: 'c', availableQtyKg: 'x' }] };
    assert.equal(kpiFigures(ok(bad), OFF, OFF).totalAvailable, '—');
  });

  it('degrades only the KPIs whose own source is missing', () => {
    const noOverview = kpiFigures(FAILED, ok(2), ok({ count: 7, more: false }));
    assert.deepEqual(noOverview, {
      totalAvailable: '—',
      batches: '7',
      lowStock: '—',
      pendingVerification: '—',
      inTransit: '2',
      discrepancies: '—',
    });
    const noTransfers = kpiFigures(ok(OVERVIEW), OFF, LOADING);
    assert.equal(noTransfers.inTransit, '—');
    assert.equal(noTransfers.batches, '…');
    assert.equal(noTransfers.lowStock, '5');
  });

  it('counts batches and distinct products, marking a cut-off page as a lower bound', () => {
    const items = [{ cropId: 'x' }, { cropId: 'x' }, { cropId: 'y' }];
    assert.deepEqual(batchFigures(items, false), {
      batches: { count: 3, more: false },
      products: { count: 2, more: false },
    });
    assert.equal(pageCountText(batchFigures(items, true).batches), '3+');
    assert.equal(pageCountText(pageCount(3, false)), '3');
  });

  it('sums batches over warehouses only when every warehouse is known', () => {
    assert.deepEqual(sumBatches([ok(bf(4)), ok(bf(6))]), ok({ count: 10, more: false }));
    assert.deepEqual(sumBatches([ok(bf(4)), ok(bf(100, true))]), ok({ count: 104, more: true }));
    assert.deepEqual(sumBatches([ok(bf(4)), FAILED, LOADING]), FAILED);
    assert.deepEqual(sumBatches([ok(bf(4)), LOADING]), LOADING);
    assert.deepEqual(sumBatches([OFF, OFF]), OFF);
    assert.deepEqual(sumBatches([]), ok({ count: 0, more: false }));
  });

  it('shows a warehouse its own available stock, and a dash when the overview has no row for it', () => {
    assert.equal(availableText(ok(OVERVIEW), 'a'), '1,200.1 kg');
    assert.equal(availableText(ok(OVERVIEW), 'zzz'), '—');
    assert.equal(availableText(LOADING, 'a'), '…');
    assert.equal(availableText(FAILED, 'a'), '—');
  });

  it('prints only real counts', () => {
    assert.equal(countText(0), '0');
    assert.equal(countText(1234), '1,234');
    assert.equal(countText(null), '—');
    assert.equal(countText(-1), '—');
    assert.equal(countText(1.5), '—');
  });

  it('separates failed sources (retry) from sources the role cannot read (note)', () => {
    assert.deepEqual(sourceStatus([ok(1), LOADING]), { failed: false, off: false });
    assert.deepEqual(sourceStatus([ok(1), FAILED]), { failed: true, off: false });
    assert.deepEqual(sourceStatus([OFF, FAILED]), { failed: true, off: true });
  });
});
