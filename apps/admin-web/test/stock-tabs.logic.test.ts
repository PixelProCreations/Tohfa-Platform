/**
 * Pure logic behind the inventory shell's Stock, Ledger and Verify tabs and the Stock Physical
 * Count & Adjustment screen, plus the mock they currently run on (stock-tabs.mock.ts), pinned to
 * the approved designs 25-28. Run with `node --import tsx --test "test/**\/*.test.ts"`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MOCK_LEDGER_MOVEMENTS,
  MOCK_STOCK_ITEMS,
  MOCK_STOCK_THRESHOLDS,
  MOCK_VERIFICATIONS,
  MOCK_VERIFY_PRODUCTS,
} from '../src/app/features/inventory/stock-tabs.mock';
import {
  EMPTY_LEDGER_FILTER,
  EMPTY_STOCK_FILTER,
  adjustmentDirection,
  countStatus,
  filterLedgerRows,
  filterStockRows,
  formatCountInput,
  formatDateTime,
  formatDay,
  formatDayMonth,
  istDate,
  pageCount,
  pageRange,
  pageRows,
  parseCountInput,
  signedQuantityGrams,
  stockHealth,
  stockKpis,
  toCsv,
  toLedgerRows,
  toStockRows,
  toVerificationRows,
  toggleChecklist,
  varianceGrams,
  verificationDisplay,
  type LedgerFilter,
  type StockFilter,
  type VerificationRecord,
} from '../src/app/features/inventory/stock-tabs.logic';

const LOW = 50_000;

describe('Stock tab', () => {
  it('BR-165: a zero balance is out of stock, below the configured low threshold is low, otherwise healthy', () => {
    assert.equal(stockHealth(0, LOW), 'OUT');
    assert.equal(stockHealth(12_000, LOW), 'LOW');
    assert.equal(stockHealth(49_999, LOW), 'LOW');
    assert.equal(stockHealth(50_000, LOW), 'HEALTHY');
    assert.equal(stockHealth(245_000, LOW), 'HEALTHY');
  });

  it('BR-165: with no threshold configured a stocked row is never flagged low (no stand-in constant)', () => {
    assert.equal(stockHealth(1, null), 'HEALTHY');
    assert.equal(stockHealth(0, null), 'OUT');
  });

  it('converts kg strings to integer grams and classifies each row', () => {
    const rows = toStockRows(MOCK_STOCK_ITEMS, MOCK_STOCK_THRESHOLDS.lowStockThresholdKg);
    const tomato = rows.find((r) => r.cropName === 'Tomato');
    assert.ok(tomato);
    assert.equal(tomato.availableGrams, 245_000);
    assert.equal(tomato.reservedGrams, 50_000);
    assert.equal(tomato.allocatedGrams, 120_000);
    assert.equal(tomato.health, 'HEALTHY');
  });

  it('the mock matches design 25: 4 products, 2 healthy, 1 low, 1 out', () => {
    const rows = toStockRows(MOCK_STOCK_ITEMS, MOCK_STOCK_THRESHOLDS.lowStockThresholdKg);
    assert.deepEqual(
      rows.map((r) => [r.cropName, r.health]),
      [
        ['Tomato', 'HEALTHY'],
        ['Carrot', 'LOW'],
        ['Beetroot', 'HEALTHY'],
        ['Spinach', 'OUT'],
      ],
    );
    assert.deepEqual(stockKpis(rows), { total: 4, healthy: 2, low: 1, out: 1 });
  });

  it('every mock stock row carries a cropId for the crop detail route', () => {
    for (const item of MOCK_STOCK_ITEMS) assert.match(item.cropId, /\S/);
  });

  it('search matches crop name and batch code, case-insensitively', () => {
    const rows = toStockRows(MOCK_STOCK_ITEMS, MOCK_STOCK_THRESHOLDS.lowStockThresholdKg);
    const f = (patch: Partial<StockFilter>): string[] =>
      filterStockRows(rows, { ...EMPTY_STOCK_FILTER, ...patch }).map((r) => r.cropName);
    assert.deepEqual(f({ query: 'carr' }), ['Carrot']);
    assert.deepEqual(f({ query: rows[0]!.batchCodes[0]!.toLowerCase() }), ['Tomato']);
    assert.deepEqual(f({ query: 'nothing-matches' }), []);
  });

  it('filters by warehouse, grade and stock status, and the empty filter keeps everything', () => {
    const rows = toStockRows(MOCK_STOCK_ITEMS, MOCK_STOCK_THRESHOLDS.lowStockThresholdKg);
    const f = (patch: Partial<StockFilter>): string[] =>
      filterStockRows(rows, { ...EMPTY_STOCK_FILTER, ...patch }).map((r) => r.cropName);
    assert.equal(f({}).length, 4);
    assert.deepEqual(f({ warehouseId: rows[1]!.warehouseId }), ['Carrot']);
    assert.deepEqual(f({ grade: 'GRADE_2' }), ['Spinach']);
    assert.deepEqual(f({ health: 'HEALTHY' }), ['Tomato', 'Beetroot']);
    assert.deepEqual(f({ health: 'OUT' }), ['Spinach']);
    assert.deepEqual(f({ health: 'LOW', grade: 'GRADE_2' }), []);
  });

  it('CSV export quotes commas, quotes and newlines', () => {
    assert.equal(
      toCsv([
        ['Product', 'Warehouse'],
        ['Tomato', 'Main Warehouse, Ooty'],
        ['Say "hi"', 'a\nb'],
      ]),
      'Product,Warehouse\r\nTomato,"Main Warehouse, Ooty"\r\n"Say ""hi""","a\nb"',
    );
  });
});

describe('Ledger tab', () => {
  it('BR-37: inflows are signed +, outflows -, and holds do not change the sign of on-hand stock', () => {
    assert.equal(signedQuantityGrams('RECEIPT', 100_000), 100_000);
    assert.equal(signedQuantityGrams('DISPATCH', 20_000), -20_000);
    assert.equal(signedQuantityGrams('ALLOCATION_ONLINE', 30_000), 30_000);
    assert.equal(signedQuantityGrams('RESERVATION_HOLD', 10_000), 10_000);
  });

  it('the mock matches design 26: 8 movements with the drawn quantities and balances', () => {
    const rows = toLedgerRows(MOCK_LEDGER_MOVEMENTS);
    assert.equal(rows.length, 8);
    assert.deepEqual(
      rows.map((r) => [r.cropName, r.movementType, r.signedGrams, r.balanceGrams]),
      [
        ['Tomato', 'RECEIPT', 100_000, 100_000],
        ['Carrot', 'DISPATCH', -20_000, 80_000],
        ['Beetroot', 'ALLOCATION_ONLINE', 30_000, 110_000],
        ['Beans', 'RESERVATION_HOLD', 10_000, 100_000],
        ['Potato', 'RECEIPT', 200_000, 300_000],
        ['Cabbage', 'DISPATCH', -50_000, 250_000],
        ['Spinach', 'ALLOCATION_ONLINE', 25_000, 225_000],
        ['Onion', 'RECEIPT', 150_000, 375_000],
      ],
    );
  });

  const rows = toLedgerRows(MOCK_LEDGER_MOVEMENTS);
  const coonoor = MOCK_LEDGER_MOVEMENTS[0]!.warehouseId;
  const f = (patch: Partial<LedgerFilter>, warehouseId = coonoor): string[] =>
    filterLedgerRows(rows, warehouseId, { ...EMPTY_LEDGER_FILTER, ...patch }).map((r) => r.cropName);

  it('keeps only the selected warehouse; another warehouse is an empty list, not an error', () => {
    assert.equal(f({}).length, 8);
    assert.deepEqual(f({}, 'some-other-warehouse'), []);
  });

  it('search matches crop, grade-free product name and any reference code', () => {
    assert.deepEqual(f({ query: 'onion' }), ['Onion']);
    assert.deepEqual(f({ query: 'ORD-10242' }), ['Carrot']);
    assert.deepEqual(f({ query: 'bat-2026-00131' }), ['Potato']);
    assert.deepEqual(f({ query: 'ALO-' }), ['Beetroot', 'Spinach']);
  });

  it('filters by movement type', () => {
    assert.deepEqual(f({ movementType: 'RECEIPT' }), ['Tomato', 'Potato', 'Onion']);
    assert.deepEqual(f({ movementType: 'RESERVATION_HOLD' }), ['Beans']);
  });

  it('filters by an inclusive Asia/Kolkata date range; either bound may be open', () => {
    assert.deepEqual(f({ from: '2026-09-25', to: '2026-09-25' }), ['Potato', 'Cabbage', 'Spinach', 'Onion']);
    assert.deepEqual(f({ from: '', to: '2026-09-24' }), ['Tomato', 'Carrot', 'Beetroot', 'Beans']);
    assert.deepEqual(f({ from: '2026-10-01', to: '' }), []);
    assert.equal(f({ from: '2026-09-01', to: '2026-09-30' }).length, 8);
  });
});

describe('Verify tab and physical count', () => {
  it('BR-107: variance is counted minus system, in integer grams', () => {
    assert.equal(varianceGrams(95_000, 100_000), -5_000);
    assert.equal(varianceGrams(80_000, 80_000), 0);
    assert.equal(varianceGrams(100_500, 100_000), 500);
  });

  it('BR-107b: a count equal to the system figure is RECONCILED, any other count RECORDED', () => {
    assert.equal(countStatus(80_000, 80_000), 'RECONCILED');
    assert.equal(countStatus(95_000, 100_000), 'RECORDED');
    assert.equal(countStatus(100_001, 100_000), 'RECORDED');
  });

  it('BR-107d: a negative variance raises an adjustment down, positive up, zero raises none', () => {
    assert.equal(adjustmentDirection(-5_000), 'ADJUSTMENT_DOWN');
    assert.equal(adjustmentDirection(2_000), 'ADJUSTMENT_UP');
    assert.equal(adjustmentDirection(0), null);
  });

  it('BR-107a: a count is a non-negative decimal kg string with at most three decimals', () => {
    assert.equal(parseCountInput('95.000'), 95_000);
    assert.equal(parseCountInput(' 95 '), 95_000);
    assert.equal(parseCountInput('0.125'), 125);
    assert.equal(parseCountInput('0'), 0);
    assert.equal(parseCountInput('-1'), null);
    assert.equal(parseCountInput('1.2345'), null);
    assert.equal(parseCountInput('abc'), null);
    assert.equal(parseCountInput(''), null);
    assert.equal(formatCountInput(95_000), '95.000');
    assert.equal(formatCountInput(125), '0.125');
  });

  it('BR-37: a variance still awaiting adjustment approval is Pending Review; an approved one is Completed', () => {
    const base: VerificationRecord = {
      id: 'v',
      warehouseId: 'w',
      productId: 'p',
      cropName: 'Tomato',
      grade: 'GRADE_1',
      countedAt: '2026-09-24T10:00:00+05:30',
      systemQtyKg: '100.000',
      countedQtyKg: '95.000',
      status: 'RECONCILED',
      adjustmentStatus: 'PENDING',
    };
    assert.equal(verificationDisplay(base), 'PENDING_REVIEW');
    assert.equal(verificationDisplay({ ...base, status: 'RECORDED', adjustmentStatus: null }), 'PENDING_REVIEW');
    assert.equal(verificationDisplay({ ...base, adjustmentStatus: 'APPROVED' }), 'COMPLETED');
    assert.equal(verificationDisplay({ ...base, adjustmentStatus: 'REJECTED' }), 'REJECTED');
    assert.equal(verificationDisplay({ ...base, countedQtyKg: '100.000', adjustmentStatus: null }), 'MATCHED');
    assert.equal(verificationDisplay({ ...base, status: 'DISPUTED' }), 'DISPUTED');
  });

  it('the mock matches design 27: three counts with the drawn variances and statuses', () => {
    const rows = toVerificationRows(MOCK_VERIFICATIONS);
    assert.deepEqual(
      rows.map((r) => [r.cropName, r.systemGrams, r.countedGrams, r.varianceGrams, r.display]),
      [
        ['Tomato', 100_000, 95_000, -5_000, 'PENDING_REVIEW'],
        ['Carrot', 80_000, 80_000, 0, 'MATCHED'],
        ['Beans', 50_000, 48_000, -2_000, 'COMPLETED'],
      ],
    );
    const tomato = MOCK_VERIFY_PRODUCTS.find((p) => p.cropName === 'Tomato');
    assert.equal(tomato?.systemQtyKg, '100.000');
  });

  it('toggles one checklist item and leaves the others', () => {
    const items = [
      { id: 'a', checked: true },
      { id: 'b', checked: false },
    ];
    assert.deepEqual(toggleChecklist(items, 'b'), [
      { id: 'a', checked: true },
      { id: 'b', checked: true },
    ]);
    assert.deepEqual(toggleChecklist(items, 'a')[0], { id: 'a', checked: false });
    assert.equal(items[1]!.checked, false, 'the input list is not mutated');
  });
});

describe('Dates and paging', () => {
  it('formats instants in Asia/Kolkata as the designs draw them', () => {
    assert.equal(formatDateTime('2026-09-24T10:54:00+05:30'), '24 Sep 2026, 10:54 AM');
    assert.equal(formatDateTime('2026-09-24T09:00:00Z'), '24 Sep 2026, 02:30 PM');
    assert.equal(formatDayMonth('2026-09-24T10:54:00+05:30'), '24 Sep');
    assert.equal(istDate('2026-09-24T20:00:00Z'), '2026-09-25');
    assert.equal(formatDay('2026-09-01'), '01 Sep 2026');
  });

  it('pages rows and reports the 1-based range', () => {
    const items = Array.from({ length: 23 }, (_, i) => i + 1);
    assert.equal(pageCount(23, 10), 3);
    assert.equal(pageCount(0, 10), 1);
    assert.deepEqual(pageRows(items, 3, 10), [21, 22, 23]);
    assert.deepEqual(pageRange(3, 10, 23), { first: 21, last: 23 });
    assert.deepEqual(pageRange(1, 10, 4), { first: 1, last: 4 });
    assert.deepEqual(pageRange(1, 10, 0), { first: 0, last: 0 });
    assert.deepEqual(pageRange(9, 10, 4), { first: 1, last: 4 }, 'clamped into range');
  });
});
