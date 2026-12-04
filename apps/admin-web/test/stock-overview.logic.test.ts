/**
 * Pure logic behind Inventory → Stock Overview, and the mock it currently runs on
 * (stock-overview.mock.ts). The mock is pinned to the approved design (SA-M9-S20 "Stock
 * Overview"). Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MOCK_STOCK_CATEGORIES,
  MOCK_STOCK_PRODUCTS,
  MOCK_STOCK_SUMMARY,
  MOCK_STOCK_WAREHOUSES,
} from '../src/app/features/inventory/stock-overview.mock';
import {
  EMPTY_OVERVIEW_FILTER,
  cellStatus,
  filterOverviewRows,
  overviewCategoryOptions,
  pageCount,
  pageRange,
  pageRows,
  toOverviewRows,
  type OverviewProduct,
  type OverviewWarehouse,
} from '../src/app/features/inventory/stock-overview.logic';

const WAREHOUSES: OverviewWarehouse[] = [
  { id: 'w1', name: 'Ooty', code: 'COO' },
  { id: 'w2', name: 'Kotagiri', code: 'KOT' },
];

function product(id: string, name: string, categoryId: string, stocks: [string, string | null][]): OverviewProduct {
  return {
    id,
    name,
    unit: 'KG',
    categoryId,
    categoryName: categoryId === 'veg' ? 'Vegetables' : 'Fruits',
    stocks: stocks.map(([qtyKg, reorderLevelKg], i) => ({ warehouseId: `w${i + 1}`, qtyKg, reorderLevelKg })),
  };
}

const PRODUCTS: OverviewProduct[] = [
  product('p1', 'Tomato G1', 'veg', [['120.000', '50.000'], ['50.000', '40.000']]),
  product('p2', 'Beans', 'veg', [['220.000', '100.000'], ['180.000', '200.000']]),
  product('p3', 'Apples — Local', 'fruit', [['0.000', '100.000'], ['500.000', null]]),
];

describe('per-warehouse stock status', () => {
  it('below the reorder level is low, zero is out, otherwise ok', () => {
    assert.equal(cellStatus(179_000, 200_000), 'LOW');
    assert.equal(cellStatus(200_000, 200_000), 'OK');
    assert.equal(cellStatus(0, 200_000), 'OUT');
    assert.equal(cellStatus(0, null), 'OUT');
  });

  it('with no reorder level a stocked cell is never flagged low (no hard-coded stand-in)', () => {
    assert.equal(cellStatus(1, null), 'OK');
  });
});

describe('overview rows', () => {
  it('one row per product, cells in warehouse order, total summed in integer grams', () => {
    const rows = toOverviewRows(PRODUCTS, WAREHOUSES);
    assert.equal(rows.length, 3);
    const beans = rows[1];
    assert.ok(beans);
    assert.deepEqual(beans.cells.map((c) => c.grams), [220_000, 180_000]);
    assert.deepEqual(beans.cells.map((c) => c.status), ['OK', 'LOW']);
    assert.equal(beans.totalGrams, 400_000);
    assert.equal(beans.status, 'LOW_STOCK');
  });

  it('a warehouse the product has no record for counts as out of stock', () => {
    const rows = toOverviewRows(PRODUCTS, [...WAREHOUSES, { id: 'w9', name: 'Gudalur', code: 'GUD' }]);
    assert.deepEqual(rows[0]?.cells.map((c) => c.status), ['OK', 'OK', 'OUT']);
    assert.equal(rows[0]?.status, 'OUT_OF_STOCK');
  });

  it('row status: any out cell → out of stock, else any low cell → low stock, else in stock', () => {
    const rows = toOverviewRows(PRODUCTS, WAREHOUSES);
    assert.deepEqual(rows.map((r) => r.status), ['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK']);
  });
});

describe('filters (convenience only; scope is decided by the API, BR-30)', () => {
  const rows = toOverviewRows(PRODUCTS, WAREHOUSES);
  const names = (f: Partial<typeof EMPTY_OVERVIEW_FILTER>): string[] =>
    filterOverviewRows(rows, { ...EMPTY_OVERVIEW_FILTER, ...f }).map((r) => r.name);

  it('the empty filter keeps every row', () => {
    assert.equal(names({}).length, 3);
  });

  it('search is case-insensitive on the product name and ignores surrounding spaces', () => {
    assert.deepEqual(names({ query: '  BEAN ' }), ['Beans']);
    assert.deepEqual(names({ query: 'local' }), ['Apples — Local']);
    assert.deepEqual(names({ query: 'zzz' }), []);
  });

  it('category filter', () => {
    assert.deepEqual(names({ categoryId: 'fruit' }), ['Apples — Local']);
    assert.deepEqual(names({ categoryId: 'veg' }), ['Tomato G1', 'Beans']);
  });

  it('stock status filter, across all warehouses', () => {
    assert.deepEqual(names({ status: 'LOW_STOCK' }), ['Beans']);
    assert.deepEqual(names({ status: 'OUT_OF_STOCK' }), ['Apples — Local']);
    assert.deepEqual(names({ status: 'IN_STOCK' }), ['Tomato G1']);
  });

  it('a warehouse alone keeps the products stocked there', () => {
    assert.deepEqual(names({ warehouseId: 'w1' }), ['Tomato G1', 'Beans']);
    assert.deepEqual(names({ warehouseId: 'w2' }), ['Tomato G1', 'Beans', 'Apples — Local']);
  });

  it('a warehouse with a status judges only that warehouse', () => {
    assert.deepEqual(names({ warehouseId: 'w1', status: 'LOW_STOCK' }), []);
    assert.deepEqual(names({ warehouseId: 'w2', status: 'LOW_STOCK' }), ['Beans']);
    assert.deepEqual(names({ warehouseId: 'w1', status: 'OUT_OF_STOCK' }), ['Apples — Local']);
    assert.deepEqual(names({ warehouseId: 'w2', status: 'IN_STOCK' }), ['Tomato G1', 'Apples — Local']);
  });

  it('filters combine', () => {
    assert.deepEqual(names({ categoryId: 'veg', status: 'LOW_STOCK', query: 'tom' }), []);
    assert.deepEqual(names({ categoryId: 'veg', status: 'LOW_STOCK', query: 'be' }), ['Beans']);
  });

  it('category options are distinct and sorted by name', () => {
    assert.deepEqual(overviewCategoryOptions(PRODUCTS), [
      { id: 'fruit', name: 'Fruits' },
      { id: 'veg', name: 'Vegetables' },
    ]);
  });
});

describe('paging', () => {
  const rows = Array.from({ length: 30 }, (_, i) => i + 1);

  it('ten per page over thirty rows is three pages', () => {
    assert.equal(pageCount(30, 10), 3);
    assert.equal(pageCount(31, 10), 4);
    assert.equal(pageCount(0, 10), 1);
  });

  it('returns the page, clamping an out-of-range one', () => {
    assert.deepEqual(pageRows(rows, 3, 10), [21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
    assert.deepEqual(pageRows(rows, 9, 10), [21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
    assert.deepEqual(pageRows(rows, 0, 10), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('the footer range is 1-based and clamped to the total', () => {
    assert.deepEqual(pageRange(1, 10, 30), { first: 1, last: 10 });
    assert.deepEqual(pageRange(3, 10, 25), { first: 21, last: 25 });
    assert.deepEqual(pageRange(1, 10, 0), { first: 0, last: 0 });
  });
});

describe('mock data matches the approved design', () => {
  const rows = toOverviewRows(MOCK_STOCK_PRODUCTS, MOCK_STOCK_WAREHOUSES);

  it('KPI tiles: 126 products, 4 warehouses, 52,780 kg, 12 low-stock items', () => {
    assert.equal(MOCK_STOCK_SUMMARY.totalProducts, 126);
    assert.equal(MOCK_STOCK_SUMMARY.warehouseCount, 4);
    assert.equal(MOCK_STOCK_SUMMARY.totalStockKg, '52780.000');
    assert.equal(MOCK_STOCK_SUMMARY.lowStockItems, 12);
  });

  it('four warehouses in the design column order', () => {
    assert.deepEqual(
      MOCK_STOCK_WAREHOUSES.map((w) => `${w.name}/${w.code}`),
      ['Ooty/COO', 'Kotagiri/KOT', 'Gudalur/GUD', 'Coonoor/CNR'],
    );
  });

  it('thirty products, so the pager shows three pages of ten', () => {
    assert.equal(rows.length, 30);
    assert.equal(new Set(rows.map((r) => r.id)).size, 30);
    assert.equal(pageCount(rows.length, 10), 3);
  });

  it('the first page is the ten products of the design, with its kg figures and totals', () => {
    const first = pageRows(rows, 1, 10).map((r) => [r.name, ...r.cells.map((c) => c.grams / 1000), r.totalGrams / 1000]);
    assert.deepEqual(first, [
      ['Tomato G1', 120, 50, 40, 80, 290],
      ['Potato — Grade A', 1200, 850, 600, 1150, 3800],
      ['Cabbage', 300, 250, 200, 320, 1070],
      ['Carrot', 480, 350, 260, 420, 1510],
      ['Beans', 220, 180, 120, 210, 730],
      ['Apples — Local', 650, 500, 450, 700, 2300],
      ['Onion', 1000, 900, 820, 1050, 3770],
      ['Beetroot', 150, 120, 100, 160, 530],
      ['Cauliflower', 380, 300, 260, 340, 1280],
      ['Capsicum', 200, 180, 150, 220, 750],
    ]);
  });

  it('the design highlights Beans and Capsicum at Kotagiri and Cauliflower at Ooty as low', () => {
    const low = pageRows(rows, 1, 10).flatMap((r) =>
      r.cells.flatMap((c, i) => (c.status === 'OK' ? [] : [`${r.name}@${MOCK_STOCK_WAREHOUSES[i]?.code}`])),
    );
    assert.deepEqual(low, ['Beans@KOT', 'Cauliflower@COO', 'Capsicum@KOT']);
  });

  it('every product belongs to a known category', () => {
    const ids = new Set(MOCK_STOCK_CATEGORIES.map((c) => c.id));
    assert.ok(MOCK_STOCK_PRODUCTS.every((p) => ids.has(p.categoryId)));
  });
});
