/**
 * Pure logic behind Inventory → Warehouse Capacity, fed by the real API shapes
 * (GET /warehouses, GET /warehouses/{id}/capacity, GET /warehouses/{id}/storage-locations).
 * Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  barWidthPercent,
  capacityAreasByLocation,
  capacityAreasByType,
  capacitySummary,
  displayPercent,
  isNearFull,
  thresholdFromCapacities,
  toAreaRows,
  toBreakdownRows,
  toComparisonRows,
  toWarehouseCapacity,
  wholePercent,
  type LocationFigure,
  type WarehouseCapacity,
} from '../src/app/features/inventory/warehouse-capacity.logic';

const KG = 1000;

const ooty: WarehouseCapacity = {
  id: 'w1',
  name: 'Ooty',
  capacityGrams: 4_000 * KG,
  usedGrams: 2_720 * KG,
  status: 'OPERATIONAL',
  locationCount: 3,
};

const fig = (over: Partial<LocationFigure> & Pick<LocationFigure, 'id'>): LocationFigure => ({
  name: over.id,
  locationType: 'Cold Storage',
  capacityGrams: 1_000 * KG,
  usedGrams: 500 * KG,
  isActive: true,
  ...over,
});

describe('capacity percentages (BR-66: derived from used / capacity)', () => {
  it('BR-66: a whole percent is used / capacity x 100, rounded half up', () => {
    assert.equal(wholePercent(2_720 * KG, 4_000 * KG), 68);
    assert.equal(wholePercent(1_700 * KG, 3_250 * KG), 52);
  });
  it('BR-66: over capacity is reported above 100, never clamped', () => {
    assert.equal(wholePercent(5_000 * KG, 4_000 * KG), 125);
  });
  it('BR-66: no capacity means no utilization', () => {
    assert.equal(wholePercent(1_000, null), null);
    assert.equal(wholePercent(1_000, 0), null);
    assert.equal(displayPercent({ capacityGrams: null, usedGrams: 5 }), null);
  });
  it('the bar width is clamped to 0..100 for drawing only', () => {
    assert.equal(barWidthPercent(125), 100);
    assert.equal(barWidthPercent(null), 0);
  });
});

describe('near-full highlight', () => {
  it('BR-131: at or above the configured threshold is near full', () => {
    assert.equal(isNearFull(90, 90), true);
    assert.equal(isNearFull(89, 90), false);
  });
  it('BR-131: no usable threshold means nothing is near full', () => {
    assert.equal(isNearFull(99, null), false);
  });
  it('BR-131: the threshold is the first usable thresholdPercent the capacity reads returned', () => {
    assert.equal(thresholdFromCapacities([{ thresholdPercent: null }, { thresholdPercent: 85 }, { thresholdPercent: 90 }]), 85);
    assert.equal(thresholdFromCapacities([{}, { thresholdPercent: null }]), null);
    assert.equal(thresholdFromCapacities([]), null);
  });
});

describe('API mapping', () => {
  const w = { id: 'w1', name: 'Ooty', isActive: true };
  it('BR-66: maps decimal-kg strings to integer grams and counts locations', () => {
    assert.deepEqual(toWarehouseCapacity(w, { capacityKg: '4000.000', usedKg: '2720.500' }, 3), {
      id: 'w1',
      name: 'Ooty',
      capacityGrams: 4_000 * KG,
      usedGrams: 2_720_500,
      status: 'OPERATIONAL',
      locationCount: 3,
    });
  });
  it('a warehouse without a capacity reads as 0 capacity; an inactive one as CLOSED; a missing read as 0 used', () => {
    const r = toWarehouseCapacity({ ...w, isActive: false }, null, 0);
    assert.equal(r.capacityGrams, 0);
    assert.equal(r.usedGrams, 0);
    assert.equal(r.status, 'CLOSED');
    assert.equal(toWarehouseCapacity(w, { capacityKg: null, usedKg: '1.000' }, 0).capacityGrams, 0);
  });
});

describe('warehouse capacity rows', () => {
  it('BR-66: the summary sums capacity and used, available is the difference', () => {
    const s = capacitySummary([ooty, { ...ooty, id: 'w2', capacityGrams: 1_000 * KG, usedGrams: 0 }]);
    assert.equal(s.capacityGrams, 5_000 * KG);
    assert.equal(s.availableGrams, 2_280 * KG);
    assert.equal(s.occupiedPercent, 54);
    assert.equal(s.allOperational, true);
  });
  it('BR-66: available goes negative when over capacity, never clamped', () => {
    assert.equal(capacitySummary([{ ...ooty, usedGrams: 4_500 * KG }]).availableGrams, -500 * KG);
  });
  it('one closed warehouse clears the all-operational flag', () => {
    assert.equal(capacitySummary([ooty, { ...ooty, id: 'w2', status: 'CLOSED' }]).allOperational, false);
  });
  it('comparison rows number from 1', () => {
    assert.deepEqual(toComparisonRows([ooty], 90)[0], {
      sno: 1, id: 'w1', name: 'Ooty', percent: 68, nearFull: false,
      usedGrams: 2_720 * KG, availableGrams: 1_280 * KG, capacityGrams: 4_000 * KG,
    });
  });
  it('breakdown rows carry location count, total utilization, available and status', () => {
    assert.deepEqual(toBreakdownRows([ooty])[0], {
      sno: 1, id: 'w1', name: 'Ooty', locationCount: 3, percent: 68, availableGrams: 1_280 * KG, status: 'OPERATIONAL',
    });
  });
  it('area rows carry the percent and the near-full flag', () => {
    const rows = toAreaRows([{ id: 'a', label: 'Cold', capacityGrams: 1_000 * KG, usedGrams: 950 * KG }], 90);
    assert.deepEqual(rows[0], { id: 'a', label: 'Cold', capacityGrams: 1_000 * KG, usedGrams: 950 * KG, percent: 95, nearFull: true });
  });
});

describe('side cards derived from storage locations (locationType is free text, BR-125)', () => {
  const locs = [
    fig({ id: 'a', locationType: 'Cold Storage', usedGrams: 300 * KG }),
    fig({ id: 'b', locationType: 'cold storage', usedGrams: 200 * KG }),
    fig({ id: 'c', locationType: 'Dry', capacityGrams: 2_000 * KG, usedGrams: 100 * KG }),
    fig({ id: 'd', locationType: null, capacityGrams: null }),
    fig({ id: 'e', locationType: 'Dry', isActive: false }),
  ];
  it('groups active locations by type (case-insensitive), summing capacity and used; skips locations with no capacity and inactive ones', () => {
    const areas = capacityAreasByType(locs);
    assert.deepEqual(areas.map((a) => [a.label, a.capacityGrams / KG, a.usedGrams / KG]), [
      ['Cold Storage', 2_000, 500],
      ['Dry', 2_000, 100],
    ]);
  });
  it('lists active locations that have a capacity, fullest first, capped at the limit', () => {
    assert.deepEqual(capacityAreasByLocation(locs, 2).map((a) => a.id), ['a', 'b']);
    assert.deepEqual(capacityAreasByLocation(locs).map((a) => a.id), ['a', 'b', 'c']);
  });
});
