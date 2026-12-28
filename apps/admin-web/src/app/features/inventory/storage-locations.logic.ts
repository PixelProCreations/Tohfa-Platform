/**
 * Pure logic behind Inventory → Storage Locations. No Angular imports, so it is unit-tested
 * directly (apps/admin-web/test/storage-locations.logic.test.ts).
 *
 * Weights are integer grams; utilization reuses the BR-66 derivation and the BR-131 near-full
 * threshold from warehouse-capacity.logic.ts so both capacity screens agree.
 */
import { parseKgToGrams } from './inventory-dashboard.logic';
import { displayPercent, isNearFull, type LocationFigure } from './warehouse-capacity.logic';

export type LocationStatus = 'OCCUPIED' | 'EMPTY' | 'INACTIVE';

export interface StorageWarehouse {
  id: string;
  name: string;
}

/** The `StorageLocation` fields of docs/openapi.yaml the screen reads (BR-125). */
export interface StorageLocationDto {
  id: string;
  warehouseId: string;
  code: string;
  name: string;
  /** Free text, not an enum. */
  locationType: string | null;
  /** Display-only capacity, a kg string with 3 decimals; null when none is set. */
  capacityKg: string | null;
  /** Active batches' on-hand kg linked to this location itself. */
  usedKg: string;
  batchCount: number;
  isActive: boolean;
}

/** A storage location with weights as integer grams. */
export interface StorageLocation extends Omit<LocationFigure, 'locationType'> {
  /** Location code, unique per warehouse (BR-125); what the search matches. */
  code: string;
  warehouseId: string;
  /** Free-text storage type (BR-125); null when none was entered. */
  type: string | null;
  /** Distinct active batches held (the read's batch count). */
  stockItems: number;
}

export function toStorageLocation(d: StorageLocationDto): StorageLocation {
  return {
    id: d.id,
    warehouseId: d.warehouseId,
    code: d.code,
    name: d.name,
    type: d.locationType,
    isActive: d.isActive,
    stockItems: d.batchCount,
    capacityGrams: parseKgToGrams(d.capacityKg),
    usedGrams: parseKgToGrams(d.usedKg) ?? 0,
  };
}

/** `LocationFigure` view of a location, for the capacity roll-ups. */
export function toLocationFigure(l: StorageLocation): LocationFigure {
  return { id: l.id, name: l.name, locationType: l.type, isActive: l.isActive, capacityGrams: l.capacityGrams, usedGrams: l.usedGrams };
}

/** A deactivated location is Inactive; BR-125e: one holding any active stock is Occupied, else Empty. */
export function locationStatus(l: StorageLocation): LocationStatus {
  if (!l.isActive) return 'INACTIVE';
  return l.usedGrams > 0 || l.stockItems > 0 ? 'OCCUPIED' : 'EMPTY';
}

export interface LocationRow {
  sno: number;
  id: string;
  code: string;
  name: string;
  type: string | null;
  stockItems: number;
  status: LocationStatus;
  usedGrams: number;
  capacityGrams: number | null;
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
  /** '' for all; otherwise the exact free-text type. */
  type: string;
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
        (l.type ?? '').toLowerCase().includes(q)),
  );
}

export interface LocationGroup {
  warehouseId: string;
  name: string;
  rows: LocationRow[];
}

/** Distinct non-empty storage types, sorted, for the type filter. */
export function locationTypes(locations: readonly StorageLocation[]): string[] {
  const types = new Set<string>();
  for (const l of locations) {
    const t = l.type?.trim() ?? '';
    if (t !== '') types.add(t);
  }
  return [...types].sort((a, b) => a.localeCompare(b));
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
  return {
    warehouses: warehouses.length,
    locations: locations.length,
    occupied: locations.filter((l) => locationStatus(l) === 'OCCUPIED').length,
    empty: locations.filter((l) => locationStatus(l) === 'EMPTY').length,
  };
}

/**
 * Warehouses a caller is assigned to, from the principal's roles. A Sub Warehouse Admin holds
 * `warehouse.own.view` but not `warehouse.all.view`, so GET /warehouses is refused (403) and the
 * screen reads each assigned warehouse by id instead.
 */
export function ownWarehouseIds(roles: readonly { warehouseId?: string | null }[]): string[] {
  return [...new Set(roles.flatMap((r) => (r.warehouseId ? [r.warehouseId] : [])))];
}
