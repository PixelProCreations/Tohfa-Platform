/**
 * Pure logic behind the Inventory → crop detail page. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BatchLike } from '../src/app/features/inventory/inventory-dashboard.logic';
import {
  historyBatches,
  latestReceivedOn,
  movementTone,
  normalizeMovements,
  overallStatus,
  periodStart,
  referenceLabel,
  signedKg,
  stockByWarehouse,
} from '../src/app/features/inventory/crop-detail.logic';

const names = new Map([
  ['w1', 'Main Warehouse, Ooty'],
  ['w2', 'Coonoor Warehouse'],
]);
const thresholds = { lowGrams: 100_000, criticalGrams: 50_000 };

const batches: BatchLike[] = [
  { id: 'b1', warehouseId: 'w1', cropId: 'c1', cropName: 'Tomato', grade: 'GRADE_1', qtyAvailableKg: '120.000', receivedOn: '2026-09-20', status: 'ACTIVE' },
  { id: 'b2', warehouseId: 'w1', cropId: 'c1', cropName: 'Tomato', grade: 'GRADE_2', qtyAvailableKg: '80.000', receivedOn: '2026-09-24', status: 'ACTIVE' },
  { id: 'b3', warehouseId: 'w2', cropId: 'c1', cropName: 'Tomato', grade: 'GRADE_1', qtyAvailableKg: '10.000', receivedOn: '2026-09-22', status: 'ACTIVE' },
  { id: 'b4', warehouseId: 'w2', cropId: 'c1', cropName: 'Tomato', grade: 'GRADE_1', qtyAvailableKg: '0.000', receivedOn: '2026-09-26', status: 'DEPLETED' },
];

describe('stock by warehouse', () => {
  it('sums ACTIVE batches per warehouse in integer grams, largest first', () => {
    const rows = stockByWarehouse(batches, names, thresholds);
    assert.deepEqual(
      rows.map((r) => [r.warehouseName, r.stockGrams]),
      [
        ['Main Warehouse, Ooty', 200_000],
        ['Coonoor Warehouse', 10_000],
      ],
    );
  });

  it('gives each warehouse its share of the total for the stock bar', () => {
    const rows = stockByWarehouse(batches, names, thresholds);
    assert.equal(rows[0]?.sharePercent, 95.24);
    assert.equal(rows[1]?.sharePercent, 4.76);
  });

  it('BR-77e / BR-165: classifies each warehouse figure against the configured thresholds', () => {
    const rows = stockByWarehouse(batches, names, thresholds);
    assert.equal(rows[0]?.status, 'IN_STOCK');
    assert.equal(rows[1]?.status, 'LOW_STOCK');
  });

  it('BR-116c: the crop status is the most severe warehouse status, Not configured without thresholds', () => {
    assert.equal(overallStatus(stockByWarehouse(batches, names, thresholds), thresholds), 'LOW_STOCK');
    const none = { lowGrams: null, criticalGrams: null };
    assert.equal(overallStatus(stockByWarehouse(batches, names, none), none), 'NOT_CONFIGURED');
    assert.equal(overallStatus([], thresholds), 'LOW_STOCK');
  });

  it('reports the latest receivedOn of the ACTIVE batches', () => {
    assert.equal(latestReceivedOn(batches), '2026-09-24');
    assert.equal(latestReceivedOn([]), null);
  });

  it('reads the ledger of the most recently received batches first, capped', () => {
    assert.deepEqual(
      historyBatches(batches, 2).map((b) => b.id),
      ['b4', 'b2'],
    );
  });
});

describe('stock movement history', () => {
  it('normalizes spec and legacy ledger rows, newest first, one row per id', () => {
    const rows = normalizeMovements(
      [
        { id: 'l1', batchId: 'b1', warehouseId: 'w1', txnType: 'RECEIPT', qtyDeltaKg: '100.000', performedAt: '2026-09-22T10:45:00Z', createdByName: 'Warehouse Staff', refType: 'goods_receipt', refId: 'abcdef12-0000' },
        { id: 'l2', batchId: 'b1', warehouseId: 'w2', movementType: 'ADJUSTMENT', qtyDelta: '-20.000', createdAt: '2026-09-24T05:00:00Z' },
        { id: 'l1', batchId: 'b1', warehouseId: 'w1', txnType: 'RECEIPT', qtyDeltaKg: '100.000', performedAt: '2026-09-22T10:45:00Z' },
      ],
      names,
    );
    assert.deepEqual(
      rows.map((r) => [r.id, r.type, r.warehouseName, r.deltaGrams, r.by]),
      [
        ['l2', 'ADJUSTMENT', 'Coonoor Warehouse', -20_000, null],
        ['l1', 'RECEIPT', 'Main Warehouse, Ooty', 100_000, 'Warehouse Staff'],
      ],
    );
  });

  it('signs quantities: inflows +, outflows -', () => {
    assert.equal(signedKg(50_000), '+50');
    assert.equal(signedKg(-20_000), '-20');
    assert.equal(signedKg(0), '0');
    assert.equal(signedKg(null), null);
  });

  it('colours a movement by direction and type; unknown types are neutral', () => {
    assert.equal(movementTone('RECEIPT'), 'warning');
    assert.equal(movementTone('ADJUSTMENT'), 'success');
    assert.equal(movementTone('TRANSFER_IN'), 'info');
    assert.equal(movementTone('SALE'), 'danger');
    assert.equal(movementTone('SOMETHING_NEW'), 'neutral');
  });

  it('builds a short reference from refType + refId; none without a refId', () => {
    const prefixes = { stock_adjustment: 'ADJ', goods_receipt: 'RCV' };
    assert.equal(referenceLabel('stock_adjustment', '1a2b3c4d-5e6f', prefixes), 'ADJ-1A2B3C4D');
    assert.equal(referenceLabel('order_item', 'ffffeeee-1', prefixes), 'REF-FFFFEEEE');
    assert.equal(referenceLabel('stock_adjustment', null, prefixes), null);
  });

  it('turns a period into the ledger `from` bound; All Time has none', () => {
    const now = new Date('2026-09-30T12:00:00Z');
    assert.equal(periodStart('ALL', now), null);
    assert.equal(periodStart('7D', now), '2026-09-23T12:00:00.000Z');
    assert.equal(periodStart('30D', now), '2026-08-31T12:00:00.000Z');
  });
});
