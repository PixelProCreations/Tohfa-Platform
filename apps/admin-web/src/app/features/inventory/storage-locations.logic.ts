/**
 * Pure logic behind Inventory → Storage Locations. No Angular imports, so it is unit-tested
 * directly (apps/admin-web/test/storage-locations.logic.test.ts).
 *
 * Weights are integer grams; utilization reuses the BR-66 derivation and the BR-131 near-full
 * threshold from warehouse-capacity.logic.ts so both capacity screens agree.
 */
import { displayPercent, isNearFull, type CapacityFigure, type StorageKind } from './warehouse-capacity.logic';

export type LocationStatus = 'OCCUPIED' | 'EMPTY';

export interface StorageWarehouse {
  id: string;
  name: string;
}

/** The fields of a storage location (BR-125: used kg and batch count come with the read). */
export interface StorageLocation extends CapacityFigure {
  id: string;
  /** Location code, unique per warehouse (BR-125); what the search's "ID" matches. */
  code: string;
  warehouseId: string;
  name: string;
  type: StorageKind;
  section: string;
  /** Distinct stock items held (the read's batch count). */
  stockItems: number;
}

/** BR-125e: a location holding any active stock is Occupied; one holding none is Empty. */
export function locationStatus(l: StorageLocation): LocationStatus {
  return l.usedGrams > 0 || l.stockItems > 0 ? 'OCCUPIED' : 'EMPTY';
}

export interface LocationRow {
  sno: number;
  id: string;
  code: string;
  name: string;
  type: StorageKind;
  section: string;
  stockItems: number;
  status: LocationStatus;
  usedGrams: number;
  capacityGrams: number;
  percent: number | null;
  nearFull: boolean;
}

/** Table rows, numbered from 1 in the given order. */
export function toLocationRows(
  locations: readonly StorageLocation[],
  thresholdPercent: number | null,
): LocationRow[] {
  return locations.map((l, i) => {
    const percent = displayPercent(l);
    return {
      sno: i + 1,
      id: l.id,
      code: l.code,
      name: l.name,
      type: l.type,
      section: l.section,
      stockItems: l.stockItems,
      status: locationStatus(l),
      usedGrams: l.usedGrams,
      capacityGrams: l.capacityGrams,
      percent,
      nearFull: isNearFull(percent, thresholdPercent),
    };
  });
}

export interface LocationFilter {
  query: string;
  /** '' for all warehouses. */
  warehouseId: string;
  /** '' for all storage types. */
  type: StorageKind | '';
  /** '' for every status. */
  status: LocationStatus | '';
}

export const EMPTY_LOCATION_FILTER: Readonly<LocationFilter> = { query: '', warehouseId: '', type: '', status: '' };

/** Convenience filtering only: what a role may see was already decided by the API (BR-30). */
export function filterLocations(locations: readonly StorageLocation[], f: LocationFilter): StorageLocation[] {
  const q = f.query.trim().toLowerCase();
  return locations.filter(
    (l) =>
      (f.warehouseId === '' || l.warehouseId === f.warehouseId) &&
      (f.type === '' || l.type === f.type) &&
      (f.status === '' || locationStatus(l) === f.status) &&
      (q === '' ||
        l.name.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q) ||
        l.section.toLowerCase().includes(q)),
  );
}

export interface LocationGroup {
  warehouseId: string;
  name: string;
  rows: LocationRow[];
}

/** One group per warehouse, in warehouse order; a warehouse with no (matching) location is dropped. */
export function groupLocations(
  warehouses: readonly StorageWarehouse[],
  locations: readonly StorageLocation[],
  thresholdPercent: number | null,
): LocationGroup[] {
  return warehouses
    .map((w) => ({
      warehouseId: w.id,
      name: w.name,
      rows: toLocationRows(
        locations.filter((l) => l.warehouseId === w.id),
        thresholdPercent,
      ),
    }))
    .filter((g) => g.rows.length > 0);
}

export interface LocationSummary {
  warehouses: number;
  locations: number;
  occupied: number;
  empty: number;
}

/** The four KPI tiles. */
export function locationSummary(
  warehouses: readonly StorageWarehouse[],
  locations: readonly StorageLocation[],
): LocationSummary {
  const occupied = locations.filter((l) => locationStatus(l) === 'OCCUPIED').length;
  return {
    warehouses: warehouses.length,
    locations: locations.length,
    occupied,
    empty: locations.length - occupied,
  };
}
