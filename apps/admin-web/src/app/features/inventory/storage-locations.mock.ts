/**
 * MOCK DATA for Inventory → Storage Locations. This is the ONLY place the mock lives: it is served
 * by `StorageLocationsService`, whose methods return Observables shaped like HTTP calls, so going
 * to the API is a change to that one service file.
 *
 * Every figure is taken from the approved design ("Storage Locations", M16-S06). Weights are
 * integer grams; percentages are derived (BR-66) except where the design contradicts its own
 * figures, marked with `designPercent` and kept as drawn:
 * - Coonoor · Cold Storage - Section A: 1,380 kg of 2,000 kg is 69 %, the design prints 68 %.
 * Location codes are illustrative (the design shows none); they make the search's "ID" match work.
 */
import type { StorageLocation, StorageWarehouse } from './storage-locations.logic';

const KG = 1000;

/** BR-131: system_config `alert_capacity_utilization_percent` (seeded 90). */
export const MOCK_LOCATION_THRESHOLD_PERCENT: number | null = 90;

export const MOCK_STORAGE_WAREHOUSES: readonly StorageWarehouse[] = [
  { id: 'wh-ooty', name: 'Ooty Warehouse' },
  { id: 'wh-coonoor', name: 'Coonoor Warehouse' },
  { id: 'wh-kotagiri', name: 'Kotagiri Warehouse' },
  { id: 'wh-gudalur', name: 'Gudalur Warehouse' },
];

const COLD_A = 'Cold Storage - Section A';
const DRY_B = 'Dry Storage - Section B';

export const MOCK_STORAGE_LOCATIONS: readonly StorageLocation[] = [
  // Ooty Warehouse
  { id: 'loc-oot-cs-a', code: 'OOT-CS-A', warehouseId: 'wh-ooty', name: COLD_A, type: 'COLD', section: 'Section A', stockItems: 12, capacityGrams: 1_000 * KG, usedGrams: 750 * KG },
  { id: 'loc-oot-cs-b', code: 'OOT-CS-B', warehouseId: 'wh-ooty', name: 'Cold Storage - Section B', type: 'COLD', section: 'Section B', stockItems: 6, capacityGrams: 1_000 * KG, usedGrams: 920 * KG },
  { id: 'loc-oot-cs-c', code: 'OOT-CS-C', warehouseId: 'wh-ooty', name: 'Cold Storage - Section C', type: 'COLD', section: 'Section C', stockItems: 0, capacityGrams: 1_000 * KG, usedGrams: 0 },
  // Coonoor Warehouse
  { id: 'loc-cnr-cs-a', code: 'CNR-CS-A', warehouseId: 'wh-coonoor', name: COLD_A, type: 'COLD', section: 'Section A', stockItems: 18, capacityGrams: 2_000 * KG, usedGrams: 1_380 * KG, designPercent: 68 },
  { id: 'loc-cnr-ds-b', code: 'CNR-DS-B', warehouseId: 'wh-coonoor', name: DRY_B, type: 'DRY', section: 'Section B', stockItems: 8, capacityGrams: 1_000 * KG, usedGrams: 540 * KG },
  // Kotagiri Warehouse
  { id: 'loc-kot-cs-a', code: 'KOT-CS-A', warehouseId: 'wh-kotagiri', name: COLD_A, type: 'COLD', section: 'Section A', stockItems: 9, capacityGrams: 1_000 * KG, usedGrams: 810 * KG },
  { id: 'loc-kot-ds-b', code: 'KOT-DS-B', warehouseId: 'wh-kotagiri', name: DRY_B, type: 'DRY', section: 'Section B', stockItems: 0, capacityGrams: 1_000 * KG, usedGrams: 0 },
  // Gudalur Warehouse
  { id: 'loc-gud-cs-a', code: 'GUD-CS-A', warehouseId: 'wh-gudalur', name: COLD_A, type: 'COLD', section: 'Section A', stockItems: 5, capacityGrams: 1_000 * KG, usedGrams: 460 * KG },
  { id: 'loc-gud-ds-b', code: 'GUD-DS-B', warehouseId: 'wh-gudalur', name: DRY_B, type: 'DRY', section: 'Section B', stockItems: 3, capacityGrams: 1_000 * KG, usedGrams: 320 * KG },
];
