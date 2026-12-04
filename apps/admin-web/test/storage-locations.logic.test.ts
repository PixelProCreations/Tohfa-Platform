/**
 * Pure logic behind Inventory → Storage Locations. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_LOCATION_FILTER,
  filterLocations,
  groupLocations,
  locationStatus,
  locationSummary,
  toLocationRows,
  type StorageLocation,
  type StorageWarehouse,
} from '../src/app/features/inventory/storage-locations.logic';
import {
  MOCK_LOCATION_THRESHOLD_PERCENT,
  MOCK_STORAGE_LOCATIONS,
  MOCK_STORAGE_WAREHOUSES,
} from '../src/app/features/inventory/storage-locations.mock';

const KG = 1000;

const warehouses: StorageWarehouse[] = [
  { id: 'w1', name: 'Ooty Warehouse' },
  { id: 'w2', name: 'Coonoor Warehouse' },
  { id: 'w3', name: 'Empty Warehouse' },
];

const loc = (over: Partial<StorageLocation> & Pick<StorageLocation, 'id' | 'warehouseId'>): StorageLocation => ({
  code: over.id.toUpperCase(),
  name: 'Cold Storage - Section A',
  type: 'COLD',
  section: 'Section A',
  stockItems: 1,
  capacityGrams: 1_000 * KG,
  usedGrams: 500 * KG,
  ...over,
});

const locations: StorageLocation[] = [
  loc({ id: 'l1', warehouseId: 'w1', code: 'OOT-CS-A' }),
  loc({ id: 'l2', warehouseId: 'w1', name: 'Cold Storage - Section B', section: 'Section B', usedGrams: 920 * KG }),
  loc({ id: 'l3', warehouseId: 'w2', name: 'Dry Storage - Section B', type: 'DRY', section: 'Section B', stockItems: 0, usedGrams: 0 }),
];

describe('location status', () => {
  it('BR-125e: a location holding stock is Occupied, one holding none is Empty', () => {
    assert.equal(locationStatus(locations[0]!), 'OCCUPIED');
    assert.equal(locationStatus(locations[2]!), 'EMPTY');
  });
});

describe('location rows', () => {
  it('BR-66: utilization is used / capacity, near full at the BR-131 threshold', () => {
    const rows = toLocationRows(locations, 90);
    assert.deepEqual(
      rows.map((r) => [r.sno, r.percent, r.nearFull, r.status]),
      [
        [1, 50, false, 'OCCUPIED'],
        [2, 92, true, 'OCCUPIED'],
        [3, 0, false, 'EMPTY'],
      ],
    );
  });

  it('BR-131: with no threshold no row is highlighted', () => {
    assert.ok(toLocationRows(locations, null).every((r) => !r.nearFull));
  });
});

describe('filters (convenience only; scope is decided server-side, BR-30)', () => {
  it('no filter keeps everything', () => {
    assert.equal(filterLocations(locations, EMPTY_LOCATION_FILTER).length, 3);
  });

  it('searches name, code and section, case-insensitively', () => {
    assert.deepEqual(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, query: 'oot-cs' }).map((l) => l.id), ['l1']);
    assert.deepEqual(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, query: ' DRY ' }).map((l) => l.id), ['l3']);
    assert.equal(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, query: 'section b' }).length, 2);
  });

  it('filters by warehouse, storage type and status together', () => {
    assert.equal(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, warehouseId: 'w1' }).length, 2);
    assert.deepEqual(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, type: 'DRY' }).map((l) => l.id), ['l3']);
    assert.deepEqual(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, status: 'EMPTY' }).map((l) => l.id), ['l3']);
    assert.equal(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, warehouseId: 'w1', status: 'EMPTY' }).length, 0);
  });
});

describe('warehouse groups', () => {
  it('groups in warehouse order, numbering each group from 1, and drops empty groups', () => {
    const groups = groupLocations(warehouses, locations, 90);
    assert.deepEqual(
      groups.map((g) => [g.warehouseId, g.rows.map((r) => r.sno)]),
      [
        ['w1', [1, 2]],
        ['w2', [1]],
      ],
    );
  });

  it('the summary counts warehouses, locations, occupied and empty', () => {
    assert.deepEqual(locationSummary(warehouses, locations), {
      warehouses: 3,
      locations: 3,
      occupied: 2,
      empty: 1,
    });
  });
});

describe('the mock reproduces the approved Storage Locations design', () => {
  it('KPI tiles: 4 warehouses, 9 locations, 7 occupied, 2 empty', () => {
    assert.deepEqual(locationSummary(MOCK_STORAGE_WAREHOUSES, MOCK_STORAGE_LOCATIONS), {
      warehouses: 4,
      locations: 9,
      occupied: 7,
      empty: 2,
    });
  });

  it('groups and rows as drawn, with only the 92% row near full', () => {
    const groups = groupLocations(MOCK_STORAGE_WAREHOUSES, MOCK_STORAGE_LOCATIONS, MOCK_LOCATION_THRESHOLD_PERCENT);
    assert.deepEqual(
      groups.map((g) => [
        g.name,
        g.rows.map((r) => [r.name, r.type, r.stockItems, r.status, r.percent, r.usedGrams / KG, r.capacityGrams / KG, r.nearFull]),
      ]),
      [
        [
          'Ooty Warehouse',
          [
            ['Cold Storage - Section A', 'COLD', 12, 'OCCUPIED', 75, 750, 1_000, false],
            ['Cold Storage - Section B', 'COLD', 6, 'OCCUPIED', 92, 920, 1_000, true],
            ['Cold Storage - Section C', 'COLD', 0, 'EMPTY', 0, 0, 1_000, false],
          ],
        ],
        [
          'Coonoor Warehouse',
          [
            ['Cold Storage - Section A', 'COLD', 18, 'OCCUPIED', 68, 1_380, 2_000, false],
            ['Dry Storage - Section B', 'DRY', 8, 'OCCUPIED', 54, 540, 1_000, false],
          ],
        ],
        [
          'Kotagiri Warehouse',
          [
            ['Cold Storage - Section A', 'COLD', 9, 'OCCUPIED', 81, 810, 1_000, false],
            ['Dry Storage - Section B', 'DRY', 0, 'EMPTY', 0, 0, 1_000, false],
          ],
        ],
        [
          'Gudalur Warehouse',
          [
            ['Cold Storage - Section A', 'COLD', 5, 'OCCUPIED', 46, 460, 1_000, false],
            ['Dry Storage - Section B', 'DRY', 3, 'OCCUPIED', 32, 320, 1_000, false],
          ],
        ],
      ],
    );
  });
});
