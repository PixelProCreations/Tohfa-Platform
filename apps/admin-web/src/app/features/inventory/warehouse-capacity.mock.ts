/**
 * MOCK DATA for Inventory → Warehouse Capacity. This is the ONLY place the mock lives: it is served
 * by `WarehouseCapacityService`, whose methods return Observables shaped like HTTP calls, so going
 * to the API is a change to that one service file.
 *
 * Every figure is taken from the approved design ("Warehouse Capacity"). Weights are integer
 * grams; percentages are derived by warehouse-capacity.logic.ts (BR-66), except where the design
 * contradicts its own figures, which is marked with `designPercent` and kept as drawn:
 * - Gudalur Market: 2,270 kg used of 3,000 kg is 75.67 %, but the design prints 61 % (which is
 *   what its cold + dry breakdown, 1,054 + 780 = 1,834 kg, gives).
 * The breakdown section usage is back-computed from the printed capacity x utilization, so the
 * section sums differ slightly from the comparison's occupied figure (Ooty 2,716 vs 2,720 kg;
 * Gudalur 1,834 vs 2,270 kg). The storage-area card (cold 10,000 kg, dry 3,250 kg) is a separate
 * design figure that does not equal the per-warehouse section sums (8,000 kg / 4,500 kg).
 */
import type { CapacityArea, WarehouseCapacity } from './warehouse-capacity.logic';

const KG = 1000;

/**
 * BR-131: `thresholdPercent` as `GET /warehouses/{id}/capacity` returns it (system_config
 * `alert_capacity_utilization_percent`, seeded 90).
 */
export const MOCK_CAPACITY_THRESHOLD_PERCENT: number | null = 90;

export const MOCK_WAREHOUSE_CAPACITY: readonly WarehouseCapacity[] = [
  {
    id: 'wh-ooty',
    name: 'Ooty',
    capacityGrams: 4_000 * KG,
    usedGrams: 2_720 * KG,
    status: 'OPERATIONAL',
    sections: [
      { type: 'COLD', capacityGrams: 2_800 * KG, usedGrams: 1_960 * KG },
      { type: 'DRY', capacityGrams: 1_200 * KG, usedGrams: 756 * KG },
    ],
  },
  {
    id: 'wh-coonoor',
    name: 'Coonoor',
    capacityGrams: 3_000 * KG,
    usedGrams: 2_160 * KG,
    status: 'OPERATIONAL',
    sections: [
      { type: 'COLD', capacityGrams: 2_000 * KG, usedGrams: 1_500 * KG },
      { type: 'DRY', capacityGrams: 1_000 * KG, usedGrams: 660 * KG },
    ],
  },
  {
    id: 'wh-kotagiri',
    name: 'Kotagiri',
    capacityGrams: 2_500 * KG,
    usedGrams: 1_350 * KG,
    status: 'OPERATIONAL',
    sections: [
      { type: 'COLD', capacityGrams: 1_500 * KG, usedGrams: 840 * KG },
      { type: 'DRY', capacityGrams: 1_000 * KG, usedGrams: 510 * KG },
    ],
  },
  {
    id: 'wh-gudalur',
    name: 'Gudalur Market',
    capacityGrams: 3_000 * KG,
    usedGrams: 2_270 * KG,
    designPercent: 61,
    status: 'OPERATIONAL',
    sections: [
      { type: 'COLD', capacityGrams: 1_700 * KG, usedGrams: 1_054 * KG },
      { type: 'DRY', capacityGrams: 1_300 * KG, usedGrams: 780 * KG },
    ],
  },
];

/** "Storage Area Capacity" card. */
export const MOCK_STORAGE_AREA_CAPACITY: readonly CapacityArea[] = [
  { id: 'area-cold', label: 'Cold Storage', kind: 'COLD', capacityGrams: 10_000 * KG, usedGrams: 6_800 * KG },
  { id: 'area-dry', label: 'Dry Storage', kind: 'DRY', capacityGrams: 3_250 * KG, usedGrams: 1_700 * KG },
];

/** "Location Capacity" card. */
export const MOCK_LOCATION_CAPACITY: readonly CapacityArea[] = [
  { id: 'loc-cold-a', label: 'Cold Storage · Section A', kind: 'COLD', capacityGrams: 5_000 * KG, usedGrams: 3_600 * KG },
  { id: 'loc-cold-b', label: 'Cold Storage · Section B', kind: 'COLD', capacityGrams: 3_000 * KG, usedGrams: 1_740 * KG },
];
