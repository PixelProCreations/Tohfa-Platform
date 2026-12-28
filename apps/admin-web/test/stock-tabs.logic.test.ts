/**
 * Pure logic behind the inventory shell's Stock and Ledger tabs: the real API rows
 * (docs/openapi.yaml Batch, Allocation, AlertItem, StockLedgerEntry) mapped as the Super Admin
 * mobile app maps them. Run with `node --import tsx --test "test/**\/*.test.ts"`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { firstValueFrom, of, throwError } from 'rxjs';
import {
  EMPTY_LEDGER_FILTER,
  EMPTY_STOCK_FILTER,
  MOVEMENT_TYPES,
  aggregateStock,
  parseWarehouseParam,
  resolveWarehouseParam,
  allocatedByGroup,
  collectPages,
  cropNamesOf,
  filterLedgerRows,
  filterStockRows,
  formatCountInput,
  formatDateTime,
  formatDay,
  formatDayMonth,
  istDate,
  ledgerQueryParams,
  pageCount,
  pageRange,
  pageRows,
  parseCountInput,
  shortRef,
  stockHealth,
  stockKpis,
  toCsv,
  toLedgerRow,
  toLowStockRow,
  type AllocationDto,
  type BatchDto,
  type LedgerEntryDto,
  type StockFilter,
} from '../src/app/features/inventory/stock-tabs.logic';

const LOW = 50_000;
const OOTY = 'wh-ooty';
const COONOOR = 'wh-coonoor';
const NAMES = new Map([
  [OOTY, 'Main Warehouse, Ooty'],
  [COONOOR, 'Coonoor Warehouse'],
]);

const batch = (p: Partial<BatchDto>): BatchDto => ({
  id: 'b1',
  batchCode: 'BATCH-2026-000001',
  warehouseId: OOTY,
  cropId: 'tomato',
  cropName: 'Tomato',
  grade: 'GRADE_1',
  qtyAvailableKg: '100.000',
  receivedOn: '2026-09-20',
  storageLocation: 'Cold A',
  status: 'ACTIVE',
  ...p,
});

const BATCHES: BatchDto[] = [
  batch({}),
  batch({ id: 'b2', batchCode: 'BATCH-2026-000002', qtyAvailableKg: '145.125', receivedOn: '2026-09-24', storageLocation: 'Cold B' }),
  batch({ id: 'b3', batchCode: 'BATCH-2026-000003', warehouseId: COONOOR, cropId: 'carrot', cropName: 'Carrot', qtyAvailableKg: '12.000' }),
  batch({ id: 'b4', batchCode: 'BATCH-2026-000004', warehouseId: COONOOR, cropId: 'spinach', cropName: 'Spinach', grade: 'GRADE_2', qtyAvailableKg: '0.000' }),
  batch({ id: 'b5', status: 'EXPIRED', qtyAvailableKg: '900.000' }),
];
const rowsOf = (batches = BATCHES, allocated: ReadonlyMap<string, number> | null = null) =>
  aggregateStock(batches, { warehouseNames: NAMES, lowThresholdKg: '50.000', allocated });

describe('Stock tab', () => {
  it('BR-165: a zero balance is out of stock, below the configured low threshold is low, otherwise healthy', () => {
    assert.equal(stockHealth(0, LOW), 'OUT');
    assert.equal(stockHealth(49_999, LOW), 'LOW');
    assert.equal(stockHealth(50_000, LOW), 'HEALTHY');
  });

  it('BR-165: with no threshold configured a stocked row is never flagged low (no stand-in constant)', () => {
    assert.equal(stockHealth(1, null), 'HEALTHY');
    assert.equal(stockHealth(0, null), 'OUT');
  });

  it('BR-24: groups ACTIVE batches per warehouse, crop and grade in exact integer grams, most available first', () => {
    const rows = rowsOf();
    assert.deepEqual(
      rows.map((r) => [r.cropName, r.warehouseName, r.availableGrams, r.health]),
      [
        ['Tomato', 'Main Warehouse, Ooty', 245_125, 'HEALTHY'],
        ['Carrot', 'Coonoor Warehouse', 12_000, 'LOW'],
        ['Spinach', 'Coonoor Warehouse', 0, 'OUT'],
      ],
    );
    assert.deepEqual(rows[0]!.batches.map((b) => b.id), ['b1', 'b2']);
    assert.deepEqual(rows[0]!.storageLocations, ['Cold A', 'Cold B']);
    assert.equal(rows[0]!.lastReceivedOn, '2026-09-24');
    assert.deepEqual(stockKpis(rows), { total: 3, healthy: 1, low: 1, out: 1 });
  });

  it('a figure the API did not send stays unknown, never zero', () => {
    const [row] = rowsOf([batch({})]);
    assert.equal(row!.reservedGrams, null);
    assert.equal(row!.allocatedGrams, null);
    const [withReserved] = rowsOf([batch({ qtyReservedKg: '3.000' }), batch({ id: 'x', qtyReservedKg: '2.500' })]);
    assert.equal(withReserved!.reservedGrams, 5_500);
    const [partial] = rowsOf([batch({ qtyReservedKg: '3.000' }), batch({ id: 'x' })]);
    assert.equal(partial!.reservedGrams, null);
    const [unreadable] = rowsOf([batch({ qtyAvailableKg: 'n/a' })]);
    assert.equal(unreadable!.complete, false);
    const [unnamed] = rowsOf([batch({ cropName: undefined, warehouseId: 'gone' })]);
    assert.equal(unnamed!.cropName, null);
    assert.equal(unnamed!.warehouseName, null);
  });

  it('BR-12: allocated is the sum over every channel row of the same warehouse, crop and grade', () => {
    const rows: AllocationDto[] = [
      { warehouseId: OOTY, cropId: 'tomato', grade: 'GRADE_1', allocatedQtyKg: '70.000' },
      { warehouseId: OOTY, cropId: 'tomato', grade: 'GRADE_1', allocatedQtyKg: '10.500' },
      { warehouseId: COONOOR, cropId: 'tomato', grade: 'GRADE_1', allocatedQtyKg: '5.000' },
    ];
    const stock = rowsOf(BATCHES, allocatedByGroup(rows));
    assert.equal(stock[0]!.allocatedGrams, 80_500);
    assert.equal(stock[1]!.allocatedGrams, 0, 'known allocations with no row for the product is a real zero');
  });

  it('search matches crop name and batch code; filters by warehouse, grade, status and storage location', () => {
    const rows = rowsOf();
    const f = (patch: Partial<StockFilter>) => filterStockRows(rows, { ...EMPTY_STOCK_FILTER, ...patch }).map((r) => r.cropName);
    assert.equal(f({}).length, 3);
    assert.deepEqual(f({ query: 'carr' }), ['Carrot']);
    assert.deepEqual(f({ query: 'batch-2026-000002' }), ['Tomato']);
    assert.deepEqual(f({ warehouseId: COONOOR }), ['Carrot', 'Spinach']);
    assert.deepEqual(f({ grade: 'GRADE_2' }), ['Spinach']);
    assert.deepEqual(f({ health: 'OUT' }), ['Spinach']);
    assert.deepEqual(f({ storageLocation: 'Cold B' }), ['Tomato']);
  });

  it('CSV export quotes commas, quotes and newlines, and never lets a cell start a spreadsheet formula', () => {
    assert.equal(
      toCsv([
        ['Tomato', 'Main Warehouse, Ooty'],
        ['Say "hi"', 'a\nb'],
      ]),
      'Tomato,"Main Warehouse, Ooty"\r\n"Say ""hi""","a\nb"',
    );
    assert.equal(toCsv([['=1+1', '-5 KG']]), "'=1+1,-5 KG");
  });

  it('BR-77: a LOW_STOCK alert becomes a row with the server figures; other alert types are ignored', () => {
    const alert = {
      itemKey: 'LOW_STOCK:w:c:g',
      type: 'LOW_STOCK',
      warehouseId: COONOOR,
      params: { cropId: 'carrot', grade: 'GRADE_1', totalQtyKg: '12.000', thresholdKg: '50.000' },
    };
    const names = cropNamesOf(BATCHES);
    assert.deepEqual(toLowStockRow(alert, names), {
      id: 'LOW_STOCK:w:c:g',
      cropId: 'carrot',
      cropName: 'Carrot',
      grade: 'GRADE_1',
      warehouseId: COONOOR,
      availableGrams: 12_000,
      thresholdGrams: 50_000,
    });
    assert.equal(toLowStockRow({ ...alert, type: 'CAPACITY_NEAR_FULL' }, names), null);
    assert.equal(toLowStockRow({ ...alert, params: {} }, names), null);
  });
});

describe('collectPages', () => {
  it('follows the cursor to the end and reports a complete walk', async () => {
    const asked: (string | undefined)[] = [];
    const walked = await firstValueFrom(
      collectPages((cursor) => {
        asked.push(cursor);
        return of(
          cursor === undefined
            ? { items: [1, 2], page: { nextCursor: 'c2', hasMore: true } }
            : { items: [3], page: { nextCursor: null, hasMore: false } },
        );
      }, 5),
    );
    assert.deepEqual(asked, [undefined, 'c2']);
    assert.deepEqual(walked, { items: [1, 2, 3], complete: true });
  });

  it('stops at the page cap and says the walk is partial', async () => {
    const walked = await firstValueFrom(collectPages(() => of({ items: ['x'], page: { nextCursor: 'again', hasMore: true } }), 3));
    assert.deepEqual(walked, { items: ['x', 'x', 'x'], complete: false });
  });

  it('a failed page fails the walk instead of returning a short total', async () => {
    await assert.rejects(firstValueFrom(collectPages(() => throwError(() => new Error('boom')), 3)), /boom/);
  });
});

const entry = (p: Partial<LedgerEntryDto>): LedgerEntryDto => ({
  id: '3f2a9c1b-0000-4000-8000-000000000000',
  batchId: 'b1',
  warehouseId: OOTY,
  txnType: 'RECEIPT',
  qtyDeltaKg: '100.000',
  balanceAfterKg: '100.000',
  refType: null,
  refId: null,
  performedAt: '2026-09-24T10:54:00Z',
  remarks: null,
  createdByName: null,
  approvedByName: null,
  ...p,
});
const BY_ID = new Map(BATCHES.map((b) => [b.id, b]));

describe('Ledger tab', () => {
  it('offers exactly the StockTxnType values of docs/openapi.yaml', () => {
    assert.deepEqual(
      [...MOVEMENT_TYPES],
      ['RECEIPT', 'SALE', 'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT', 'WASTAGE', 'RETURN_IN', 'RESERVATION', 'RELEASE'],
    );
  });

  it('BR-37: the direction comes from the sign the ledger recorded, not from the movement type', () => {
    assert.equal(toLedgerRow(entry({}), BY_ID).direction, 'IN');
    const down = toLedgerRow(entry({ txnType: 'ADJUSTMENT', qtyDeltaKg: '-2.500', balanceAfterKg: '97.500' }), BY_ID);
    assert.equal(down.direction, 'OUT');
    assert.equal(down.deltaGrams, -2_500);
    assert.equal(down.balanceGrams, 97_500);
    assert.equal(down.beforeGrams, 100_000);
    assert.equal(toLedgerRow(entry({ txnType: 'ADJUSTMENT', qtyDeltaKg: '2.500' }), BY_ID).direction, 'IN');
  });

  it('names the batch when it is loaded and shows none otherwise', () => {
    const known = toLedgerRow(entry({}), BY_ID);
    assert.deepEqual([known.cropName, known.batchCode, known.grade], ['Tomato', 'BATCH-2026-000001', 'GRADE_1']);
    const unknown = toLedgerRow(entry({ batchId: 'nope' }), BY_ID);
    assert.deepEqual([unknown.cropName, unknown.batchCode, unknown.grade], [null, null, null]);
  });

  it('reads the reference in either case the server writes; only an adjustment can be opened', () => {
    const id = 'abcdef01-0000-4000-8000-000000000000';
    const adj = toLedgerRow(entry({ refType: 'stock_adjustment', refId: id }), BY_ID);
    assert.deepEqual(adj.ref, { kind: 'STOCK_ADJUSTMENT', short: 'ABCDEF01' });
    assert.equal(adj.adjustmentId, id);
    const order = toLedgerRow(entry({ refType: 'ORDER', refId: id }), BY_ID);
    assert.deepEqual(order.ref, { kind: 'ORDER', short: 'ABCDEF01' });
    assert.equal(order.adjustmentId, null);
    assert.equal(toLedgerRow(entry({}), BY_ID).ref, null);
    assert.equal(shortRef(id), 'ABCDEF01');
  });

  it('sends only the parameters the strict query accepts, with IST day bounds as UTC instants', () => {
    assert.deepEqual(ledgerQueryParams(EMPTY_LEDGER_FILTER, {}), {});
    assert.deepEqual(
      ledgerQueryParams(
        { query: 'tom', grade: 'GRADE_1', movementType: 'SALE', from: '2026-09-01', to: '2026-09-30' },
        { warehouseId: OOTY, batchId: 'b1', cursor: 'c', limit: 50 },
      ),
      {
        warehouseId: OOTY,
        batchId: 'b1',
        txnType: 'SALE',
        from: '2026-08-31T18:30:00.000Z',
        to: '2026-09-30T18:29:59.999Z',
        cursor: 'c',
        limit: '50',
      },
    );
  });

  it('search and grade narrow the loaded rows by crop, batch code or reference', () => {
    const rows = [
      toLedgerRow(entry({}), BY_ID),
      toLedgerRow(entry({ id: 'r2', batchId: 'b4', refType: 'ORDER', refId: 'abcdef01-0' }), BY_ID),
    ];
    const f = (p: object) => filterLedgerRows(rows, { ...EMPTY_LEDGER_FILTER, ...p }).map((r) => r.cropName);
    assert.deepEqual(f({}), ['Tomato', 'Spinach']);
    assert.deepEqual(f({ query: 'spin' }), ['Spinach']);
    assert.deepEqual(f({ query: '000001' }), ['Tomato']);
    assert.deepEqual(f({ query: 'abcdef' }), ['Spinach']);
    assert.deepEqual(f({ grade: 'GRADE_2' }), ['Spinach']);
  });
});

describe('Counts, dates and paging', () => {
  it('BR-107a: a count is a non-negative decimal kg string with at most three decimals', () => {
    assert.equal(parseCountInput('95.000'), 95_000);
    assert.equal(parseCountInput(' 95 '), 95_000);
    assert.equal(parseCountInput('0.125'), 125);
    assert.equal(parseCountInput('0'), 0);
    for (const bad of ['-1', '1.2345', 'abc', '']) assert.equal(parseCountInput(bad), null);
    assert.equal(formatCountInput(95_000), '95.000');
    assert.equal(formatCountInput(125), '0.125');
  });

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
    assert.deepEqual(pageRange(1, 10, 0), { first: 0, last: 0 });
    assert.deepEqual(pageRange(9, 10, 4), { first: 1, last: 4 }, 'clamped into range');
  });
});

describe('warehouseId query param', () => {
  const A = '3f2a9c1b-0000-4000-8000-000000000001';
  const B = '3f2a9c1b-0000-4000-8000-000000000002';
  const list = [{ id: A, name: 'A', isMain: false }];
  it('accepts only a uuid', () => {
    assert.equal(parseWarehouseParam(A.toUpperCase()), A);
    assert.equal(parseWarehouseParam('abc'), null);
    assert.equal(parseWarehouseParam(''), null);
    assert.equal(parseWarehouseParam(null), null);
    assert.equal(parseWarehouseParam(`${A}x`), null);
  });
  it('keeps the current choice when nothing valid was requested', () => {
    assert.equal(resolveWarehouseParam(null, 'cur', { initialId: '', showAll: true }, list), 'cur');
  });
  it('honours a requested warehouse that is listed, or unverifiable for an all-scope user', () => {
    assert.equal(resolveWarehouseParam(A, '', { initialId: '', showAll: true }, list), A);
    assert.equal(resolveWarehouseParam(B, '', { initialId: '', showAll: true }, []), B);
  });
  it('falls back to the own default for a warehouse the user cannot read', () => {
    assert.equal(resolveWarehouseParam(B, A, { initialId: A, showAll: false }, list), A);
    assert.equal(resolveWarehouseParam(B, A, { initialId: A, showAll: false }, []), A);
    assert.equal(resolveWarehouseParam(B, '', { initialId: '', showAll: true }, list), '');
  });
});
