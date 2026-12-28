/**
 * Pure logic of the Warehouses list screen. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  barWidth,
  filterRows,
  formatKg,
  formatPercent,
  locationOptions,
  pageRange,
  paginate,
  parseKgToGrams,
  sortWarehouses,
  toRows,
  utilizationTone,
  type WarehouseLike,
} from '../src/app/features/warehouses/warehouses-list.logic';
import type { Fetched, OverviewLike, WarehouseFigures } from '../src/app/features/warehouses/warehouse-overview.logic';

const WAREHOUSES: WarehouseLike[] = [
  { id: 'a', code: 'WH-001', name: 'Ooty', type: 'MAIN', city: 'Ooty', isActive: true },
  { id: 'b', code: 'WH-002', name: 'Coonoor', type: 'SUB', city: 'Coonoor', isActive: true },
  { id: 'c', code: 'WH-003', name: 'Kotagiri', type: 'SUB', city: 'Kotagiri', isActive: false },
  { id: 'd', code: 'WH-004', name: 'Nilgiris', type: 'SUB', city: null, isActive: true },
];

const ok = <T>(data: T): Fetched<T> => ({ status: 'ok', data });

function figures(capacity: WarehouseFigures['capacity']): WarehouseFigures {
  return {
    capacity,
    batches: ok({ batches: { count: 12, more: false }, products: { count: 4, more: false } }),
    pendingReceipts: ok({ count: 100, more: true }),
    transfers: ok(3),
    discrepancies: { status: 'off' },
  };
}

const cap = (id: string, capacityKg: string | null, utilizationPercent: number | null, thresholdPercent: number | null) =>
  figures(ok({ warehouseId: id, capacityKg, utilizationPercent, thresholdPercent }));

const FIGURES: Record<string, WarehouseFigures> = {
  a: cap('a', '7000.500', 68, 90),
  b: cap('b', '7000.000', 74, 70),
  c: cap('c', null, null, null),
  d: figures({ status: 'failed' }),
};

const OVERVIEW: Fetched<OverviewLike> = ok({
  warehouses: [{ warehouseId: 'a', availableQtyKg: '4820.000' }],
  lowStockCount: 0,
  unreconciledVerificationCount: 0,
  varianceUnreconciledVerificationCount: 0,
});

const NO_FILTER = { query: '', status: '' as const, location: '' };

describe('warehouses list logic', () => {
  it('parses decimal kg strings to integer grams', () => {
    assert.equal(parseKgToGrams('4820.000'), 4_820_000);
    assert.equal(parseKgToGrams('0.1'), 100);
    assert.equal(parseKgToGrams('-1.250'), -1250);
    assert.equal(parseKgToGrams(null), null);
    assert.equal(parseKgToGrams('abc'), null);
  });

  it('formats grams as grouped kg, decimals only when present', () => {
    assert.equal(formatKg(20_540_000), '20,540');
    assert.equal(formatKg(1_200_500), '1,200.5');
    // Two decimals as the API sends them: 89.6 must not read as a 90 % threshold that was not reached.
    assert.equal(formatPercent(72.25), '72.25');
    assert.equal(formatPercent(68), '68');
  });

  it('BR-131: the bar turns near-full at or above the configured threshold, never a constant', () => {
    assert.equal(utilizationTone(68, 90), 'ok');
    assert.equal(utilizationTone(90, 90), 'near');
    assert.equal(utilizationTone(76, null), 'unknown');
    assert.equal(utilizationTone(null, 90), 'none');
  });

  it('clamps only the drawn bar width, not the value', () => {
    assert.equal(barWidth(130), 100);
    assert.equal(barWidth(-5), 0);
    assert.equal(barWidth(null), 0);
  });

  it('BR-66, BR-131: joins every figure by warehouse id; a failed capacity blanks only its own row', () => {
    const rows = toRows(WAREHOUSES, OVERVIEW, FIGURES);
    assert.equal(rows[0]?.capacity, '7,000.5 kg');
    assert.equal(rows[0]?.utilization, 68);
    assert.equal(rows[0]?.tone, 'ok');
    assert.equal(rows[1]?.tone, 'near');
    assert.equal(rows[2]?.capacity, '—');
    assert.equal(rows[2]?.utilization, null);
    assert.equal(rows[3]?.capacityFailed, true);
    assert.equal(rows[3]?.tone, 'none');
    assert.equal(rows[3]?.batches, '12');
  });

  it('shows the same per-warehouse figures as the mobile card', () => {
    const row = toRows(WAREHOUSES, OVERVIEW, FIGURES)[0];
    assert.equal(row?.products, '4');
    assert.equal(row?.batches, '12');
    assert.equal(row?.available, '4,820 kg');
    assert.equal(row?.pendingReceipts, '100+');
    assert.equal(row?.transfers, '3');
    assert.equal(row?.discrepancies, '—');
  });

  it('shows the loading mark for a warehouse whose figures have not been requested yet', () => {
    const row = toRows(WAREHOUSES, { status: 'loading' }, {})[0];
    assert.equal(row?.available, '…');
    assert.equal(row?.capacity, '…');
    assert.equal(row?.batches, '…');
  });

  it('orders active first, then main before sub, then by name', () => {
    assert.deepEqual(sortWarehouses([...WAREHOUSES].reverse()).map((w) => w.id), ['a', 'b', 'd', 'c']);
  });

  it('lists distinct, sorted, non-empty cities', () => {
    assert.deepEqual(locationOptions(WAREHOUSES), ['Coonoor', 'Kotagiri', 'Ooty']);
  });

  it('filters by name, code or city, status and location', () => {
    const rows = toRows(WAREHOUSES, OVERVIEW, FIGURES);
    assert.deepEqual(filterRows(rows, { ...NO_FILTER, query: 'wh-003' }).map((r) => r.id), ['c']);
    assert.deepEqual(filterRows(rows, { ...NO_FILTER, query: 'coon' }).map((r) => r.id), ['b']);
    const active = filterRows(rows, { ...NO_FILTER, status: 'ACTIVE' });
    assert.deepEqual(active.map((r) => r.id), ['a', 'b', 'd']);
    assert.deepEqual(filterRows(rows, { ...NO_FILTER, status: 'INACTIVE' }).map((r) => r.id), ['c']);
    assert.deepEqual(filterRows(rows, { ...NO_FILTER, location: 'Ooty' }).map((r) => r.id), ['a']);
  });

  it('pages and reports the shown range', () => {
    assert.deepEqual(paginate([1, 2, 3, 4, 5], 2, 2), [3, 4]);
    assert.deepEqual(pageRange(4, 1, 10), { first: 1, last: 4 });
    assert.deepEqual(pageRange(25, 3, 10), { first: 21, last: 25 });
    assert.deepEqual(pageRange(0, 1, 10), { first: 0, last: 0 });
  });
});
