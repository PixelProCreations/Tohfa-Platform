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
  summarize,
  toRows,
  utilizationTone,
  type CapacityLike,
  type WarehouseLike,
} from '../src/app/features/warehouses/warehouses-list.logic';

const WAREHOUSES: WarehouseLike[] = [
  { id: 'a', code: 'WH-001', name: 'Ooty', type: 'MAIN', city: 'Ooty', isActive: true, staffCount: 12 },
  { id: 'b', code: 'WH-002', name: 'Coonoor', type: 'SUB', city: 'Coonoor', isActive: true, staffCount: 15 },
  { id: 'c', code: 'WH-003', name: 'Kotagiri', type: 'SUB', city: 'Kotagiri', isActive: false, staffCount: 14 },
  { id: 'd', code: 'WH-004', name: 'Nilgiris', type: 'SUB', city: null, isActive: true, staffCount: 15 },
];

const CAPS = new Map<string, CapacityLike>([
  ['a', { warehouseId: 'a', usedKg: '4820.000', utilizationPercent: 68, thresholdPercent: 90 }],
  ['b', { warehouseId: 'b', usedKg: '5240.000', utilizationPercent: 74, thresholdPercent: 70 }],
  ['c', { warehouseId: 'c', usedKg: '6120.500', utilizationPercent: 76, thresholdPercent: null }],
  // d: capacity call failed / not returned
]);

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
    assert.equal(formatPercent(72.25), '72');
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

  it('joins capacities by id and leaves a missing capacity null', () => {
    const rows = toRows(WAREHOUSES, CAPS);
    assert.equal(rows[0].inventoryGrams, 4_820_000);
    assert.equal(rows[1].tone, 'near');
    assert.equal(rows[3].inventoryGrams, null);
    assert.equal(rows[3].utilization, null);
    assert.equal(rows[3].tone, 'none');
    assert.deepEqual(rows.map((r) => r.sno), [1, 2, 3, 4]);
  });

  it('lists distinct, sorted, non-empty cities', () => {
    assert.deepEqual(locationOptions(WAREHOUSES), ['Coonoor', 'Kotagiri', 'Ooty']);
  });

  it('filters by name, code or city, status and location, and renumbers', () => {
    const rows = toRows(WAREHOUSES, CAPS);
    assert.deepEqual(filterRows(rows, { ...NO_FILTER, query: 'wh-003' }).map((r) => r.id), ['c']);
    assert.deepEqual(filterRows(rows, { ...NO_FILTER, query: 'coon' }).map((r) => r.id), ['b']);
    const active = filterRows(rows, { ...NO_FILTER, status: 'ACTIVE' });
    assert.deepEqual(active.map((r) => r.id), ['a', 'b', 'd']);
    assert.deepEqual(active.map((r) => r.sno), [1, 2, 3]);
    assert.deepEqual(filterRows(rows, { ...NO_FILTER, status: 'INACTIVE' }).map((r) => r.id), ['c']);
    assert.deepEqual(filterRows(rows, { ...NO_FILTER, location: 'Ooty' }).map((r) => r.id), ['a']);
  });

  it('summarizes the shown rows, ignoring unknown figures', () => {
    const s = summarize(toRows(WAREHOUSES, CAPS));
    assert.equal(s.total, 4);
    assert.equal(s.inventoryGrams, 4_820_000 + 5_240_000 + 6_120_500);
    assert.equal(s.avgUtilization, (68 + 74 + 76) / 3);
    assert.equal(s.staff, 56);
    const empty = summarize([]);
    assert.equal(empty.inventoryGrams, null);
    assert.equal(empty.avgUtilization, null);
  });

  it('pages and reports the shown range', () => {
    assert.deepEqual(paginate([1, 2, 3, 4, 5], 2, 2), [3, 4]);
    assert.deepEqual(pageRange(4, 1, 10), { first: 1, last: 4 });
    assert.deepEqual(pageRange(25, 3, 10), { first: 21, last: 25 });
    assert.deepEqual(pageRange(0, 1, 10), { first: 0, last: 0 });
  });
});
