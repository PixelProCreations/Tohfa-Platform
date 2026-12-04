/**
 * Pure logic behind the Inter-Warehouse Transfer screens (designs 22–24). Run with `pnpm test:unit`.
 *
 * The API enforces BR-102 independently; these tests pin the client-side mirror of the rules so the
 * Create Transfer button never offers a request the server is certain to refuse.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_FILTER,
  canSubmit,
  countTransfers,
  filterTransfers,
  formatDate,
  formatDateRange,
  formatDateTime12,
  formatDateTime24,
  istTimestamp,
  addDays,
  nextTransferNumber,
  transferBalance,
  validateDraft,
  type TransferDraft,
  type TransferRow,
} from '../src/app/features/transfers/transfers.logic';
import { MOCK_TRANSFERS } from '../src/app/features/transfers/transfers.mock';

const DRAFT: TransferDraft = {
  sourceId: 'wh-ooty',
  destinationId: 'wh-coonoor',
  productId: 'tomato-g1',
  quantity: '50',
  reason: 'LOW_STOCK_REBALANCING',
};
const AVAILABLE_120_KG = 120_000;

function row(partial: Partial<TransferRow>): TransferRow {
  return {
    id: 'TRF-1',
    transferNumber: 'TRF-1',
    fromWarehouseId: 'wh-ooty',
    fromWarehouseName: 'Ooty Warehouse',
    toWarehouseId: 'wh-coonoor',
    toWarehouseName: 'Coonoor Warehouse',
    items: 'Potatoes',
    qtyKg: '10',
    createdAt: '2026-10-12T10:24:00+05:30',
    expectedArrival: '2026-10-14',
    status: 'CREATED',
    ...partial,
  };
}

describe('create-transfer validation (BR-102)', () => {
  it('accepts a complete draft within the stock at source', () => {
    assert.deepEqual(validateDraft(DRAFT, AVAILABLE_120_KG), []);
  });

  it('BR-102a: rejects a transfer whose destination is the source warehouse', () => {
    const errors = validateDraft({ ...DRAFT, destinationId: DRAFT.sourceId }, AVAILABLE_120_KG);
    assert.ok(errors.includes('SAME_WAREHOUSE'));
  });

  it('BR-102a: requires both warehouses and a product', () => {
    const errors = validateDraft({ ...DRAFT, sourceId: '', destinationId: '', productId: '' }, null);
    assert.ok(errors.includes('SOURCE_REQUIRED'));
    assert.ok(errors.includes('DESTINATION_REQUIRED'));
    assert.ok(errors.includes('PRODUCT_REQUIRED'));
    assert.ok(!errors.includes('SAME_WAREHOUSE'), 'two blanks are not "the same warehouse"');
  });

  it('BR-102a: quantity must be a positive decimal with at most three decimals', () => {
    assert.ok(validateDraft({ ...DRAFT, quantity: '' }, AVAILABLE_120_KG).includes('QUANTITY_REQUIRED'));
    assert.ok(validateDraft({ ...DRAFT, quantity: '0' }, AVAILABLE_120_KG).includes('QUANTITY_NOT_POSITIVE'));
    assert.ok(validateDraft({ ...DRAFT, quantity: '-5' }, AVAILABLE_120_KG).includes('QUANTITY_NOT_POSITIVE'));
    assert.ok(validateDraft({ ...DRAFT, quantity: '1.2345' }, AVAILABLE_120_KG).includes('QUANTITY_INVALID'));
    assert.ok(validateDraft({ ...DRAFT, quantity: 'ten' }, AVAILABLE_120_KG).includes('QUANTITY_INVALID'));
    assert.deepEqual(validateDraft({ ...DRAFT, quantity: '0.001' }, AVAILABLE_120_KG), []);
  });

  it('BR-102b: rejects a quantity above the stock available at source, compared in integer grams', () => {
    assert.ok(validateDraft({ ...DRAFT, quantity: '120.001' }, AVAILABLE_120_KG).includes('QUANTITY_EXCEEDS_AVAILABLE'));
    assert.deepEqual(validateDraft({ ...DRAFT, quantity: '120' }, AVAILABLE_120_KG), []);
    assert.deepEqual(validateDraft({ ...DRAFT, quantity: '119.999' }, AVAILABLE_120_KG), []);
  });

  it('BR-102b: with no known stock at source nothing can be transferred', () => {
    assert.ok(validateDraft(DRAFT, null).includes('AVAILABILITY_UNKNOWN'));
    assert.ok(validateDraft(DRAFT, 0).includes('QUANTITY_EXCEEDS_AVAILABLE'));
  });

  it('requires a transfer reason', () => {
    assert.ok(validateDraft({ ...DRAFT, reason: '' }, AVAILABLE_120_KG).includes('REASON_REQUIRED'));
  });

  it('enables Create Transfer only for a valid draft the user has confirmed', () => {
    assert.equal(canSubmit(DRAFT, AVAILABLE_120_KG, false), false);
    assert.equal(canSubmit(DRAFT, AVAILABLE_120_KG, true), true);
    assert.equal(canSubmit({ ...DRAFT, quantity: '500' }, AVAILABLE_120_KG, true), false);
  });
});

describe('list filtering', () => {
  const rows = [
    row({ id: 'a', transferNumber: 'TRF-00284', items: 'Potatoes, Carrots', status: 'IN_TRANSIT', createdAt: '2026-10-12T10:24:00+05:30' }),
    row({ id: 'b', transferNumber: 'TRF-00285', fromWarehouseId: 'wh-coonoor', fromWarehouseName: 'Coonoor Warehouse', toWarehouseId: 'wh-kotagiri', toWarehouseName: 'Kotagiri Warehouse', items: 'Cabbage, Beans', status: 'ARRIVED', createdAt: '2026-10-11T16:15:00+05:30' }),
    row({ id: 'c', transferNumber: 'TRF-00286', status: 'RECEIVED', createdAt: '2026-09-30T09:00:00+05:30' }),
  ];

  it('the empty filter keeps every row', () => {
    assert.equal(filterTransfers(rows, EMPTY_FILTER).length, 3);
  });

  it('searches transfer ID, either warehouse and the items, case-insensitively', () => {
    assert.deepEqual(filterTransfers(rows, { ...EMPTY_FILTER, query: 'trf-00285' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterTransfers(rows, { ...EMPTY_FILTER, query: 'kotagiri' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterTransfers(rows, { ...EMPTY_FILTER, query: 'carrots' }).map((r) => r.id), ['a']);
  });

  it('filters by status, source and destination', () => {
    assert.deepEqual(filterTransfers(rows, { ...EMPTY_FILTER, status: 'ARRIVED' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterTransfers(rows, { ...EMPTY_FILTER, fromWarehouseId: 'wh-coonoor' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterTransfers(rows, { ...EMPTY_FILTER, toWarehouseId: 'wh-coonoor' }).map((r) => r.id), ['a', 'c']);
  });

  it('filters by an inclusive created-date range', () => {
    const october = { ...EMPTY_FILTER, dateFrom: '2026-10-01', dateTo: '2026-10-11' };
    assert.deepEqual(filterTransfers(rows, october).map((r) => r.id), ['b']);
    assert.deepEqual(filterTransfers(rows, { ...EMPTY_FILTER, dateFrom: '2026-10-12' }).map((r) => r.id), ['a']);
  });

  it('counts the KPI tiles: Arrived includes Received, Total includes cancelled', () => {
    const counts = countTransfers([...rows, row({ id: 'd', status: 'CREATED' }), row({ id: 'e', status: 'CANCELLED' })]);
    assert.deepEqual(counts, { total: 5, created: 1, inTransit: 1, arrived: 2 });
  });
});

describe('the mock matches design 22.png', () => {
  it('has 48 transfers whose tiles read 48 / 8 / 12 / 26', () => {
    assert.equal(MOCK_TRANSFERS.length, 48);
    assert.deepEqual(countTransfers(MOCK_TRANSFERS), { total: 48, created: 8, inTransit: 12, arrived: 26 });
  });

  it('starts with TRF-00284 … TRF-00293 as drawn', () => {
    assert.deepEqual(
      MOCK_TRANSFERS.slice(0, 10).map((r) => `${r.transferNumber} ${r.qtyKg} ${r.status}`),
      [
        'TRF-00284 200 IN_TRANSIT',
        'TRF-00285 350 ARRIVED',
        'TRF-00286 500 RECEIVED',
        'TRF-00287 300 CREATED',
        'TRF-00288 450 RECEIVED',
        'TRF-00289 250 IN_TRANSIT',
        'TRF-00290 600 ARRIVED',
        'TRF-00291 400 RECEIVED',
        'TRF-00292 550 ARRIVED',
        'TRF-00293 200 CREATED',
      ],
    );
  });

  it('every mock transfer falls inside the default Oct 1 – Oct 31, 2026 range', () => {
    const october = { ...EMPTY_FILTER, dateFrom: '2026-10-01', dateTo: '2026-10-31' };
    assert.equal(filterTransfers(MOCK_TRANSFERS, october).length, 48);
  });

  it('never sends a transfer to its own source', () => {
    assert.ok(MOCK_TRANSFERS.every((r) => r.fromWarehouseId !== r.toWarehouseId));
  });
});

describe('transfer numbers', () => {
  it('continues after the highest existing number', () => {
    assert.equal(nextTransferNumber(['TRF-00284', 'TRF-00331', 'TRF-00290']), 'TRF-00332');
    assert.equal(nextTransferNumber([]), 'TRF-00001');
  });
});

describe('formatting as the designs draw it', () => {
  it('formats dates, times and the date-range chip', () => {
    assert.equal(formatDate('2026-10-14'), '14 Oct 2026');
    assert.equal(formatDateTime12('2026-10-12T10:24:00+05:30'), '12 Oct 2026, 10:24 AM');
    assert.equal(formatDateTime12('2026-10-11T16:15:00+05:30'), '11 Oct 2026, 04:15 PM');
    assert.equal(formatDateTime12('2026-10-09T00:05:00+05:30'), '09 Oct 2026, 12:05 AM');
    assert.equal(formatDateTime24('2026-10-12T09:10:00+05:30'), '12 Oct 2026, 09:10');
    assert.equal(formatDateRange('2026-10-01', '2026-10-31'), 'Oct 1 – Oct 31, 2026');
    assert.equal(formatDateRange('2025-12-30', '2026-01-02'), 'Dec 30, 2025 – Jan 2, 2026');
    assert.equal(formatDateRange('', ''), '');
  });

  it('stamps new transfers in IST wall-clock time and adds calendar days', () => {
    assert.equal(istTimestamp(new Date('2026-12-02T04:30:00Z')), '2026-12-02T10:00:00+05:30');
    assert.equal(addDays('2026-10-31', 2), '2026-11-02');
  });
});

describe('received-quantity balance (BR-102e, BR-126)', () => {
  it('an in-transit transfer still expects everything not yet accounted for', () => {
    const b = transferBalance({ status: 'IN_TRANSIT', dispatchedGrams: 50_000, receivedGrams: 0, damagedGrams: 0, missingGrams: 0, excessGrams: 0 });
    assert.deepEqual(b, { stillExpectedGrams: 50_000, mismatch: { kind: 'STILL_EXPECTED', grams: 50_000 } });
  });

  it('BR-126: damaged and missing quantities are part of the shortfall, not still expected', () => {
    const b = transferBalance({ status: 'RECEIVED', dispatchedGrams: 50_000, receivedGrams: 47_000, damagedGrams: 2_000, missingGrams: 1_000, excessGrams: 0 });
    assert.deepEqual(b, { stillExpectedGrams: 0, mismatch: { kind: 'SHORT', grams: 3_000 } });
  });

  it('a fully received transfer has no mismatch; an over-delivery shows the excess', () => {
    assert.deepEqual(
      transferBalance({ status: 'RECEIVED', dispatchedGrams: 50_000, receivedGrams: 50_000, damagedGrams: 0, missingGrams: 0, excessGrams: 0 }).mismatch,
      { kind: 'NONE', grams: 0 },
    );
    assert.deepEqual(
      transferBalance({ status: 'ARRIVED', dispatchedGrams: 50_000, receivedGrams: 51_000, damagedGrams: 0, missingGrams: 0, excessGrams: 1_000 }).mismatch,
      { kind: 'EXCESS', grams: 1_000 },
    );
  });
});
