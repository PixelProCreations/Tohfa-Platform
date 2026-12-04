/**
 * Pure logic behind Inventory → Warehouse Capacity. Run with `pnpm test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  barWidthPercent,
  capacitySummary,
  displayPercent,
  isNearFull,
  sectionCell,
  toAreaRows,
  toBreakdownRows,
  toComparisonRows,
  wholePercent,
  type WarehouseCapacity,
} from '../src/app/features/inventory/warehouse-capacity.logic';
import {
  MOCK_CAPACITY_THRESHOLD_PERCENT,
  MOCK_LOCATION_CAPACITY,
  MOCK_STORAGE_AREA_CAPACITY,
  MOCK_WAREHOUSE_CAPACITY,
} from '../src/app/features/inventory/warehouse-capacity.mock';

const KG = 1000;

const ooty: WarehouseCapacity = {
  id: 'w1',
  name: 'Ooty',
  capacityGrams: 4_000 * KG,
  usedGrams: 2_720 * KG,
  status: 'OPERATIONAL',
  sections: [
    { type: 'COLD', capacityGrams: 2_800 * KG, usedGrams: 1_960 * KG },
    { type: 'DRY', capacityGrams: 1_200 * KG, usedGrams: 756 * KG },
  ],
};

describe('capacity percentages (BR-66: derived from used / capacity)', () => {
  it('BR-66: a whole percent is used / capacity x 100, rounded half up', () => {
    assert.equal(wholePercent(2_720 * KG, 4_000 * KG), 68);
    assert.equal(wholePercent(1_700 * KG, 3_250 * KG), 52);
    assert.equal(wholePercent(1, 200), 1);
  });

  it('BR-66: over capacity is reported above 100, never clamped', () => {
    assert.equal(wholePercent(5_000 * KG, 4_000 * KG), 125);
  });

  it('BR-66: no capacity means no utilization', () => {
    assert.equal(wholePercent(1_000, null), null);
    assert.equal(wholePercent(1_000, 0), null);
  });

  it('a design-stated percent wins over the derived one (mock only)', () => {
    assert.equal(displayPercent({ capacityGrams: 3_000 * KG, usedGrams: 2_270 * KG, designPercent: 61 }), 61);
    assert.equal(displayPercent({ capacityGrams: 3_000 * KG, usedGrams: 2_270 * KG }), 76);
  });

  it('the bar width is clamped to 0..100 for drawing only', () => {
    assert.equal(barWidthPercent(125), 100);
    assert.equal(barWidthPercent(-3), 0);
    assert.equal(barWidthPercent(null), 0);
    assert.equal(barWidthPercent(68), 68);
  });
});

describe('near-full highlight', () => {
  it('BR-131: at or above the configured threshold is near full', () => {
    assert.equal(isNearFull(92, 90), true);
    assert.equal(isNearFull(90, 90), true);
    assert.equal(isNearFull(89, 90), false);
  });

  it('BR-131: no usable threshold means nothing is near full (no hard-coded stand-in)', () => {
    assert.equal(isNearFull(99, null), false);
    assert.equal(isNearFull(null, 90), false);
  });
});

describe('warehouse capacity rows', () => {
  it('BR-66: the summary sums capacity and used, available is the difference', () => {
    const s = capacitySummary([ooty, { ...ooty, id: 'w2', capacityGrams: 1_000 * KG, usedGrams: 0 }]);
    assert.equal(s.capacityGrams, 5_000 * KG);
    assert.equal(s.usedGrams, 2_720 * KG);
    assert.equal(s.availableGrams, 2_280 * KG);
    assert.equal(s.occupiedPercent, 54);
    assert.equal(s.availablePercent, 46);
    assert.equal(s.allOperational, true);
  });

  it('BR-66: available goes negative when over capacity, never clamped', () => {
    const s = capacitySummary([{ ...ooty, usedGrams: 4_500 * KG }]);
    assert.equal(s.availableGrams, -500 * KG);
  });

  it('one non-operational warehouse clears the all-operational flag', () => {
    assert.equal(capacitySummary([ooty, { ...ooty, id: 'w2', status: 'MAINTENANCE' }]).allOperational, false);
  });

  it('comparison rows number from 1 and carry utilization, used, available and total', () => {
    const [row] = toComparisonRows([ooty], 90);
    assert.deepEqual(row, {
      sno: 1,
      id: 'w1',
      name: 'Ooty',
      percent: 68,
      nearFull: false,
      usedGrams: 2_720 * KG,
      availableGrams: 1_280 * KG,
      capacityGrams: 4_000 * KG,
    });
  });

  it('a section cell shows its capacity and its own utilization', () => {
    assert.deepEqual(sectionCell(ooty, 'COLD'), { capacityGrams: 2_800 * KG, percent: 70 });
    assert.deepEqual(sectionCell(ooty, 'DRY'), { capacityGrams: 1_200 * KG, percent: 63 });
    assert.equal(sectionCell({ ...ooty, sections: [] }, 'DRY'), null);
  });

  it('breakdown rows pair the sections with the total utilization and status', () => {
    const [row] = toBreakdownRows([ooty]);
    assert.equal(row?.sno, 1);
    assert.equal(row?.percent, 68);
    assert.equal(row?.availableGrams, 1_280 * KG);
    assert.equal(row?.status, 'OPERATIONAL');
    assert.deepEqual(row?.cold, { capacityGrams: 2_800 * KG, percent: 70 });
  });

  it('area rows carry the percent and the near-full flag', () => {
    const rows = toAreaRows([{ id: 'a', label: 'Cold', kind: 'COLD', capacityGrams: 1_000 * KG, usedGrams: 950 * KG }], 90);
    assert.deepEqual(rows[0], {
      id: 'a',
      label: 'Cold',
      kind: 'COLD',
      capacityGrams: 1_000 * KG,
      usedGrams: 950 * KG,
      percent: 95,
      nearFull: true,
    });
  });
});

describe('the mock reproduces the approved Warehouse Capacity design', () => {
  it('KPI tiles: 12,500 kg total, 68% / 8,500 kg occupied, 32% / 4,000 kg available, operational', () => {
    const s = capacitySummary(MOCK_WAREHOUSE_CAPACITY);
    assert.equal(s.capacityGrams, 12_500 * KG);
    assert.equal(s.usedGrams, 8_500 * KG);
    assert.equal(s.occupiedPercent, 68);
    assert.equal(s.availableGrams, 4_000 * KG);
    assert.equal(s.availablePercent, 32);
    assert.equal(s.allOperational, true);
  });

  it('comparison: utilization, occupied, available and total per warehouse', () => {
    assert.deepEqual(
      toComparisonRows(MOCK_WAREHOUSE_CAPACITY, MOCK_CAPACITY_THRESHOLD_PERCENT).map((r) => [
        r.name,
        r.percent,
        r.usedGrams / KG,
        r.availableGrams / KG,
        r.capacityGrams / KG,
      ]),
      [
        ['Ooty', 68, 2_720, 1_280, 4_000],
        ['Coonoor', 72, 2_160, 840, 3_000],
        ['Kotagiri', 54, 1_350, 1_150, 2_500],
        ['Gudalur Market', 61, 2_270, 730, 3_000],
      ],
    );
  });

  it('breakdown: cold and dry capacity | utilization per warehouse', () => {
    assert.deepEqual(
      toBreakdownRows(MOCK_WAREHOUSE_CAPACITY).map((r) => [
        r.cold && [r.cold.capacityGrams / KG, r.cold.percent],
        r.dry && [r.dry.capacityGrams / KG, r.dry.percent],
        r.percent,
      ]),
      [
        [[2_800, 70], [1_200, 63], 68],
        [[2_000, 75], [1_000, 66], 72],
        [[1_500, 56], [1_000, 51], 54],
        [[1_700, 62], [1_300, 60], 61],
      ],
    );
  });

  it('storage area and location cards', () => {
    const t = MOCK_CAPACITY_THRESHOLD_PERCENT;
    assert.deepEqual(
      toAreaRows(MOCK_STORAGE_AREA_CAPACITY, t).map((r) => [r.percent, r.usedGrams / KG, r.capacityGrams / KG]),
      [
        [68, 6_800, 10_000],
        [52, 1_700, 3_250],
      ],
    );
    assert.deepEqual(
      toAreaRows(MOCK_LOCATION_CAPACITY, t).map((r) => [r.percent, r.usedGrams / KG, r.capacityGrams / KG]),
      [
        [72, 3_600, 5_000],
        [58, 1_740, 3_000],
      ],
    );
  });
});
