/**
 * Pure logic behind Inventory → Storage Locations, fed by the real `StorageLocation` API shape.
 * Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EMPTY_LOCATION_FILTER,
  filterLocations,
  groupLocations,
  locationStatus,
  locationSummary,
  locationTypes,
  toLocationRows,
  toStorageLocation,
  type StorageLocation,
  type StorageLocationDto,
  type StorageWarehouse,
} from '../src/app/features/inventory/storage-locations.logic';

const KG = 1000;

const warehouses: StorageWarehouse[] = [
  { id: 'w1', name: 'Ooty Warehouse' },
  { id: 'w2', name: 'Coonoor Warehouse' },
  { id: 'w3', name: 'Empty Warehouse' },
];

const loc = (over: Partial<StorageLocation> & Pick<StorageLocation, 'id' | 'warehouseId'>): StorageLocation => ({
  code: over.id.toUpperCase(),
  name: 'Cold Storage A',
  type: 'Cold Storage',
  isActive: true,
  stockItems: 1,
  capacityGrams: 1_000 * KG,
  usedGrams: 500 * KG,
  ...over,
});

const locations: StorageLocation[] = [
  loc({ id: 'l1', warehouseId: 'w1', code: 'OOT-CS-A' }),
  loc({ id: 'l2', warehouseId: 'w1', name: 'Cold Storage B', usedGrams: 920 * KG }),
  loc({ id: 'l3', warehouseId: 'w2', name: 'Dry Storage B', type: 'Dry', stockItems: 0, usedGrams: 0 }),
  loc({ id: 'l4', warehouseId: 'w2', name: 'Old Shed', type: null, isActive: false, stockItems: 0, usedGrams: 0, capacityGrams: null }),
];

describe('API mapping', () => {
  const dto: StorageLocationDto = {
    id: 'x', warehouseId: 'w1', code: 'CS-A01', name: 'Cold Storage A', locationType: 'Cold Storage',
    capacityKg: '2000.000', usedKg: '120.500', batchCount: 4, isActive: true,
  };
  it('BR-125: maps kg strings to integer grams, batchCount to stock items, free-text type through', () => {
    assert.deepEqual(toStorageLocation(dto), {
      id: 'x', warehouseId: 'w1', code: 'CS-A01', name: 'Cold Storage A', type: 'Cold Storage',
      isActive: true, stockItems: 4, capacityGrams: 2_000 * KG, usedGrams: 120_500,
    });
  });
  it('a null capacity stays null (display-only, BR-125)', () => {
    assert.equal(toStorageLocation({ ...dto, capacityKg: null }).capacityGrams, null);
  });
});

describe('location status', () => {
  it('BR-125e: holding stock is Occupied, holding none is Empty, deactivated is Inactive', () => {
    assert.equal(locationStatus(locations[0]!), 'OCCUPIED');
    assert.equal(locationStatus(locations[2]!), 'EMPTY');
    assert.equal(locationStatus(locations[3]!), 'INACTIVE');
  });
});

describe('location rows', () => {
  it('BR-66 / BR-131: utilization is used / capacity, near full at the threshold, null without a capacity', () => {
    assert.deepEqual(toLocationRows(locations, 90).map((r) => [r.sno, r.percent, r.nearFull, r.status]), [
      [1, 50, false, 'OCCUPIED'],
      [2, 92, true, 'OCCUPIED'],
      [3, 0, false, 'EMPTY'],
      [4, null, false, 'INACTIVE'],
    ]);
  });
  it('BR-131: with no threshold no row is highlighted', () => {
    assert.ok(toLocationRows(locations, null).every((r) => !r.nearFull));
  });
});

describe('filters (convenience only; scope is decided server-side, BR-30)', () => {
  it('searches name, code and type, case-insensitively', () => {
    assert.deepEqual(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, query: 'oot-cs' }).map((l) => l.id), ['l1']);
    assert.deepEqual(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, query: ' DRY ' }).map((l) => l.id), ['l3']);
  });
  it('filters by warehouse, exact type and status together', () => {
    assert.equal(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, warehouseId: 'w1' }).length, 2);
    assert.deepEqual(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, type: 'Dry' }).map((l) => l.id), ['l3']);
    assert.deepEqual(filterLocations(locations, { ...EMPTY_LOCATION_FILTER, status: 'INACTIVE' }).map((l) => l.id), ['l4']);
  });
  it('the type options are the distinct non-empty types, sorted', () => {
    assert.deepEqual(locationTypes(locations), ['Cold Storage', 'Dry']);
  });
});

describe('warehouse groups and summary', () => {
  it('groups in warehouse order, numbering from 1, dropping empty groups', () => {
    assert.deepEqual(groupLocations(warehouses, locations, 90).map((g) => [g.warehouseId, g.rows.map((r) => r.sno)]), [
      ['w1', [1, 2]],
      ['w2', [1, 2]],
    ]);
  });
  it('the summary counts warehouses, locations, occupied and empty (inactive counts as neither)', () => {
    assert.deepEqual(locationSummary(warehouses, locations), { warehouses: 3, locations: 4, occupied: 2, empty: 1 });
  });
});

import { ownWarehouseIds } from '../src/app/features/inventory/storage-locations.logic';

describe('ownWarehouseIds (Sub Warehouse Admin cannot call GET /warehouses)', () => {
  it('returns the distinct warehouse ids of the roles, skipping unscoped ones', () => {
    assert.deepEqual(
      ownWarehouseIds([{ warehouseId: 'a' }, { warehouseId: null }, {}, { warehouseId: 'a' }, { warehouseId: 'b' }]),
      ['a', 'b'],
    );
    assert.deepEqual(ownWarehouseIds([]), []);
  });
});
