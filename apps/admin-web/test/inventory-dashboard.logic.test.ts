/**
 * Pure logic behind the Inventory & Warehouse dashboard. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  INVENTORY_QUICK_LINKS,
  aggregateItems,
  categoryOptions,
  classifyStock,
  filterItems,
  formatKg,
  paginate,
  parseKgToGrams,
  stockAlerts,
  sumKg,
  utilizationPercent,
  withCategories,
  type BatchLike,
} from '../src/app/features/inventory/inventory-dashboard.logic';

describe('kg quantities are exact (decimal strings, never floats)', () => {
  it('parses three-decimal kg strings into integer grams', () => {
    assert.equal(parseKgToGrams('250.000'), 250_000);
    assert.equal(parseKgToGrams('1.5'), 1_500);
    assert.equal(parseKgToGrams('0.001'), 1);
    assert.equal(parseKgToGrams('-12.250'), -12_250);
    assert.equal(parseKgToGrams('12'), 12_000);
  });

  it('rejects anything that is not a Quantity', () => {
    assert.equal(parseKgToGrams(null), null);
    assert.equal(parseKgToGrams(undefined), null);
    assert.equal(parseKgToGrams(''), null);
    assert.equal(parseKgToGrams('1.2345'), null);
    assert.equal(parseKgToGrams('abc'), null);
  });

  it('sums without float drift (0.1 + 0.2 is 0.3)', () => {
    assert.equal(sumKg(['0.100', '0.200']), 300);
    assert.equal(sumKg(['2860.000', '1120.000', '560.000', '280.000']), 4_820_000);
    assert.equal(sumKg([null, 'bad', '1.000']), 1_000);
  });

  it('formats grams as grouped kg, keeping real decimals only', () => {
    assert.equal(formatKg(4_810_000), '4,810');
    assert.equal(formatKg(1_200_500), '1,200.5');
    assert.equal(formatKg(0), '0');
    assert.equal(formatKg(1), '0.001');
    assert.equal(formatKg(-2_500), '-2.5');
  });
});

describe('warehouse utilization', () => {
  it('BR-66: utilization is used / capacity x 100, rounded to 2 decimals', () => {
    assert.equal(utilizationPercent(12_500_250, 30_000_000), 41.67);
    assert.equal(utilizationPercent(2_860_000, 5_000_000), 57.2);
  });

  it('BR-66: over capacity is reported above 100, never clamped', () => {
    assert.equal(utilizationPercent(6_000_000, 5_000_000), 120);
  });

  it('BR-66: no capacity set means no utilization', () => {
    assert.equal(utilizationPercent(1_000, null), null);
    assert.equal(utilizationPercent(1_000, 0), null);
  });
});

describe('stock status classification', () => {
  const thresholds = { lowGrams: 100_000, criticalGrams: 50_000 };

  it('BR-165: a group below the critical threshold is Low Stock', () => {
    assert.equal(classifyStock(49_999, thresholds), 'LOW_STOCK');
  });

  it('BR-77e: a group below the low-stock threshold (but not critical) is Reorder Soon', () => {
    assert.equal(classifyStock(50_000, thresholds), 'REORDER_SOON');
    assert.equal(classifyStock(99_999, thresholds), 'REORDER_SOON');
  });

  it('BR-77e: at or above the low-stock threshold is In Stock', () => {
    assert.equal(classifyStock(100_000, thresholds), 'IN_STOCK');
  });

  it('BR-116c: with no usable threshold the status is Not configured, never a hard-coded default', () => {
    assert.equal(classifyStock(1, { lowGrams: null, criticalGrams: null }), 'NOT_CONFIGURED');
  });

  it('BR-116c: one missing threshold leaves the other in force', () => {
    assert.equal(classifyStock(10, { lowGrams: null, criticalGrams: 50 }), 'LOW_STOCK');
    assert.equal(classifyStock(60, { lowGrams: null, criticalGrams: 50 }), 'IN_STOCK');
    assert.equal(classifyStock(10, { lowGrams: 50, criticalGrams: null }), 'REORDER_SOON');
  });
});

describe('inventory items are warehouse + crop + grade groups of ACTIVE batches', () => {
  const batches: BatchLike[] = [
    { id: 'b1', warehouseId: 'w1', cropId: 'c1', cropName: 'Tomato', grade: 'GRADE_1', qtyAvailableKg: '120.000', receivedOn: '2026-09-20', status: 'ACTIVE' },
    { id: 'b2', warehouseId: 'w1', cropId: 'c1', cropName: 'Tomato', grade: 'GRADE_1', qtyAvailableKg: '80.000', receivedOn: '2026-09-24', status: 'ACTIVE' },
    { id: 'b3', warehouseId: 'w2', cropId: 'c1', cropName: 'Tomato', grade: 'GRADE_1', qtyAvailableKg: '10.000', receivedOn: '2026-09-22', status: 'ACTIVE' },
    { id: 'b4', warehouseId: 'w1', cropId: 'c2', cropName: 'Carrot', grade: 'GRADE_2', qtyAvailable: '360.000', receivedOn: '2026-09-21', status: 'ACTIVE' },
    { id: 'b5', warehouseId: 'w1', cropId: 'c2', cropName: 'Carrot', grade: 'GRADE_2', qtyAvailableKg: '5.000', receivedOn: '2026-09-25', status: 'DEPLETED' },
  ];
  const names = new Map([
    ['w1', 'Main Warehouse, Ooty'],
    ['w2', 'Coonoor Warehouse'],
  ]);
  const thresholds = { lowGrams: 100_000, criticalGrams: 50_000 };

  it('BR-24a: two batches of one crop/grade in one warehouse present as one figure', () => {
    const items = aggregateItems(batches, names, thresholds);
    const tomatoOoty = items.find((i) => i.warehouseId === 'w1' && i.cropId === 'c1');
    assert.ok(tomatoOoty);
    assert.equal(tomatoOoty.stockGrams, 200_000);
    assert.equal(tomatoOoty.batchCount, 2);
    assert.equal(tomatoOoty.lastUpdated, '2026-09-24');
    assert.equal(tomatoOoty.latestBatchId, 'b2');
    assert.equal(tomatoOoty.warehouseName, 'Main Warehouse, Ooty');
    assert.equal(tomatoOoty.status, 'IN_STOCK');
  });

  it('keeps warehouses apart, skips non-ACTIVE batches, and reads the legacy qtyAvailable field', () => {
    const items = aggregateItems(batches, names, thresholds);
    assert.equal(items.length, 3);
    const carrot = items.find((i) => i.cropId === 'c2');
    assert.equal(carrot?.stockGrams, 360_000);
    assert.equal(items.find((i) => i.warehouseId === 'w2')?.status, 'LOW_STOCK');
  });

  it('orders items by crop name, then warehouse name', () => {
    const items = aggregateItems(batches, names, thresholds);
    assert.deepEqual(
      items.map((i) => `${i.cropName}@${i.warehouseName}`),
      ['Carrot@Main Warehouse, Ooty', 'Tomato@Coonoor Warehouse', 'Tomato@Main Warehouse, Ooty'],
    );
  });

  it('filters by warehouse and by free text on crop or warehouse name', () => {
    const items = aggregateItems(batches, names, thresholds);
    assert.equal(filterItems(items, { warehouseId: 'w2', query: '' }).length, 1);
    assert.equal(filterItems(items, { warehouseId: '', query: 'carr' }).length, 1);
    assert.equal(filterItems(items, { warehouseId: '', query: 'COONOOR' }).length, 1);
    assert.equal(filterItems(items, { warehouseId: '', query: '  ' }).length, 3);
  });

  it('stock alerts list Low Stock before Reorder Soon, smallest stock first, never In Stock', () => {
    const items = aggregateItems(
      [
        ...batches,
        { id: 'b6', warehouseId: 'w2', cropId: 'c3', cropName: 'Onion', grade: 'GRADE_1', qtyAvailableKg: '60.000', receivedOn: '2026-09-23', status: 'ACTIVE' },
      ],
      names,
      thresholds,
    );
    const alerts = stockAlerts(items, 5);
    assert.deepEqual(
      alerts.map((a) => `${a.cropName}:${a.status}`),
      ['Tomato:LOW_STOCK', 'Onion:REORDER_SOON'],
    );
    assert.equal(stockAlerts(items, 1).length, 1);
  });
});

describe('client-side paging', () => {
  const rows = Array.from({ length: 36 }, (_, i) => i + 1);

  it('returns the requested page and clamps an out-of-range page', () => {
    assert.deepEqual(paginate(rows, 1, 7), [1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(paginate(rows, 6, 7), [36]);
    assert.deepEqual(paginate(rows, 99, 7), [36]);
    assert.deepEqual(paginate([], 1, 7), []);
  });
});

describe('quick links', () => {
  const link = (label: string) => INVENTORY_QUICK_LINKS.find((q) => q.label === label);

  it('Stock Overview opens /inventory/overview, gated on inventory.batch.view', () => {
    assert.deepEqual(
      { route: link('Stock Overview')?.route, permission: link('Stock Overview')?.permission },
      { route: '/inventory/overview', permission: 'inventory.batch.view' },
    );
  });

  it('Inter-Warehouse Transfers opens /transfers, gated on transfer.inter_warehouse.view', () => {
    assert.deepEqual(
      { route: link('Inter-Warehouse Transfers')?.route, permission: link('Inter-Warehouse Transfers')?.permission },
      { route: '/transfers', permission: 'transfer.inter_warehouse.view' },
    );
  });

  it('View Capacity opens /inventory/capacity, gated on warehouse.all.view', () => {
    assert.deepEqual(
      { route: link('View Capacity')?.route, permission: link('View Capacity')?.permission },
      { route: '/inventory/capacity', permission: 'warehouse.all.view' },
    );
  });

  it('Storage Locations opens /inventory/storage-locations, gated on inventory.batch.view', () => {
    assert.deepEqual(
      { route: link('Storage Locations')?.route, permission: link('Storage Locations')?.permission },
      { route: '/inventory/storage-locations', permission: 'inventory.batch.view' },
    );
  });

  it('every permission code exists in docs/rbac.json', () => {
    const rbac = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as unknown;
    const codes = new Set<string>();
    const walk = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v !== null && typeof v === 'object') {
        const o = v as Record<string, unknown>;
        if (typeof o['code'] === 'string') codes.add(o['code']);
        Object.values(o).forEach(walk);
      }
    };
    walk(rbac);
    for (const q of INVENTORY_QUICK_LINKS) assert.ok(codes.has(q.permission), q.permission);
  });
});

describe('crop categories (crop_master.category_id → catalog category name)', () => {
  const batches: BatchLike[] = [
    { id: 'b1', warehouseId: 'w1', cropId: 'c1', cropName: 'Tomato', grade: 'GRADE_1', qtyAvailableKg: '200.000', receivedOn: '2026-09-24', status: 'ACTIVE' },
    { id: 'b2', warehouseId: 'w1', cropId: 'c2', cropName: 'Mango', grade: 'GRADE_1', qtyAvailableKg: '50.000', receivedOn: '2026-09-24', status: 'ACTIVE' },
    { id: 'b3', warehouseId: 'w1', cropId: 'c3', cropName: 'Unknown', grade: 'GRADE_1', qtyAvailableKg: '5.000', receivedOn: '2026-09-24', status: 'ACTIVE' },
  ];
  const thresholds = { lowGrams: null, criticalGrams: null };
  const byCrop = new Map([
    ['c1', { categoryId: 'veg', categoryName: 'Vegetables' }],
    ['c2', { categoryId: 'fruit', categoryName: 'Fruits' }],
  ]);

  it('items carry no category until the crop taxonomy names one', () => {
    const items = aggregateItems(batches, new Map(), thresholds);
    assert.ok(items.every((i) => i.categoryId === null && i.categoryName === null));
  });

  it('attaches each crop its category and leaves unknown crops uncategorised', () => {
    const items = withCategories(aggregateItems(batches, new Map(), thresholds), byCrop);
    assert.equal(items.find((i) => i.cropId === 'c1')?.categoryName, 'Vegetables');
    assert.equal(items.find((i) => i.cropId === 'c3')?.categoryId, null);
  });

  it('offers each category once, sorted by name, and filters by it', () => {
    const items = withCategories(aggregateItems(batches, new Map(), thresholds), byCrop);
    assert.deepEqual(categoryOptions(items), [
      { id: 'fruit', name: 'Fruits' },
      { id: 'veg', name: 'Vegetables' },
    ]);
    assert.deepEqual(
      filterItems(items, { warehouseId: '', query: '', categoryId: 'veg' }).map((i) => i.cropName),
      ['Tomato'],
    );
    assert.equal(filterItems(items, { warehouseId: '', query: '', categoryId: '' }).length, 3);
  });
});
