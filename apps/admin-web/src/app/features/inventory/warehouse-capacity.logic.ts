/**
 * Pure logic behind Inventory → Warehouse Capacity. No Angular imports, so it is unit-tested
 * directly (apps/admin-web/test/warehouse-capacity.logic.test.ts).
 *
 * Weights are integer grams (see inventory-dashboard.logic.ts `parseKgToGrams`), so every sum is
 * exact and the only rounding is the final whole percent.
 */
import { parseKgToGrams, utilizationPercent } from './inventory-dashboard.logic';

/** `warehouses.isActive` mapped to the operating state drawn on the screen. */
export type WarehouseOperatingStatus = 'OPERATIONAL' | 'CLOSED';

/** Something with a capacity and a used figure. A null capacity means none is set (BR-66). */
export interface CapacityFigure {
  capacityGrams: number | null;
  usedGrams: number;
}

export interface WarehouseCapacity extends CapacityFigure {
  id: string;
  name: string;
  status: WarehouseOperatingStatus;
  /** Number of storage locations the warehouse has (BR-125). */
  locationCount: number;
  /** A warehouse with no capacity set reads as 0 (utilization is then null). */
  capacityGrams: number;
}

/** The slice of a storage location the capacity cards roll up. */
export interface LocationFigure extends CapacityFigure {
  id: string;
  name: string;
  /** Free text (BR-125), not an enum. */
  locationType: string | null;
  isActive: boolean;
}

/** A storage-area or storage-location line on the two side cards. */
export interface CapacityArea extends CapacityFigure {
  id: string;
  label: string;
}

/** The fields of `GET /warehouses` the capacity screens read. */
export interface WarehouseHead {
  id: string;
  name: string;
  isActive: boolean;
}

/** The fields of `GET /warehouses/{id}/capacity` the capacity screens read. */
export interface CapacityRead {
  capacityKg: string | null;
  usedKg: string;
}

/** Joins a warehouse with its capacity read; a failed or missing read counts as 0 used (BR-66). */
export function toWarehouseCapacity(
  w: WarehouseHead,
  cap: CapacityRead | null,
  locationCount: number,
): WarehouseCapacity {
  return {
    id: w.id,
    name: w.name,
    capacityGrams: parseKgToGrams(cap?.capacityKg) ?? 0,
    usedGrams: parseKgToGrams(cap?.usedKg) ?? 0,
    status: w.isActive ? 'OPERATIONAL' : 'CLOSED',
    locationCount,
  };
}

/**
 * BR-131: the near-full threshold is `thresholdPercent` as the capacity read returns it (system_config
 * `alert_capacity_utilization_percent`); it is the same for every warehouse, so the first usable one wins.
 */
export function thresholdFromCapacities(reads: readonly { thresholdPercent?: number | null }[]): number | null {
  for (const r of reads) {
    if (typeof r.thresholdPercent === 'number') return r.thresholdPercent;
  }
  return null;
}

/** BR-66 utilization as a whole percent (half up), never clamped; null without a capacity. */
export function wholePercent(usedGrams: number, capacityGrams: number | null): number | null {
  const p = utilizationPercent(usedGrams, capacityGrams);
  return p === null ? null : Math.round(p);
}

/** The percent to print, always derived (BR-66). */
export function displayPercent(f: CapacityFigure): number | null {
  return wholePercent(f.usedGrams, f.capacityGrams);
}

/** Width of a progress bar fill. Clamped for drawing only; the printed figure is never clamped. */
export function barWidthPercent(percent: number | null): number {
  if (percent === null) return 0;
  return Math.min(100, Math.max(0, percent));
}

/**
 * BR-131: near full at or above `thresholdPercent` (system_config
 * `alert_capacity_utilization_percent`, as `GET /warehouses/{id}/capacity` returns it). A null
 * threshold highlights nothing: no constant stands in for a missing value.
 */
export function isNearFull(percent: number | null, thresholdPercent: number | null): boolean {
  if (percent === null || thresholdPercent === null) return false;
  return percent >= thresholdPercent;
}

export interface CapacitySummary {
  capacityGrams: number;
  usedGrams: number;
  /** Capacity minus used; negative when over capacity (BR-66, never clamped). */
  availableGrams: number;
  occupiedPercent: number | null;
  availablePercent: number | null;
  allOperational: boolean;
}

/** The four KPI tiles, summed across the warehouses. */
export function capacitySummary(warehouses: readonly WarehouseCapacity[]): CapacitySummary {
  const capacityGrams = warehouses.reduce((acc, w) => acc + w.capacityGrams, 0);
  const usedGrams = warehouses.reduce((acc, w) => acc + w.usedGrams, 0);
  const availableGrams = capacityGrams - usedGrams;
  return {
    capacityGrams,
    usedGrams,
    availableGrams,
    occupiedPercent: wholePercent(usedGrams, capacityGrams),
    availablePercent: wholePercent(availableGrams, capacityGrams),
    allOperational: warehouses.length > 0 && warehouses.every((w) => w.status === 'OPERATIONAL'),
  };
}

export interface ComparisonRow {
  sno: number;
  id: string;
  name: string;
  percent: number | null;
  nearFull: boolean;
  usedGrams: number;
  availableGrams: number;
  capacityGrams: number;
}

/** "Warehouse Comparison" rows, numbered from 1 in the given order. */
export function toComparisonRows(
  warehouses: readonly WarehouseCapacity[],
  thresholdPercent: number | null,
): ComparisonRow[] {
  return warehouses.map((w, i) => {
    const percent = displayPercent(w);
    return {
      sno: i + 1,
      id: w.id,
      name: w.name,
      percent,
      nearFull: isNearFull(percent, thresholdPercent),
      usedGrams: w.usedGrams,
      availableGrams: w.capacityGrams - w.usedGrams,
      capacityGrams: w.capacityGrams,
    };
  });
}

export interface BreakdownRow {
  sno: number;
  id: string;
  name: string;
  locationCount: number;
  percent: number | null;
  availableGrams: number;
  status: WarehouseOperatingStatus;
}

/** "Warehouse Capacity Breakdown" rows, numbered from 1 in the given order. */
export function toBreakdownRows(warehouses: readonly WarehouseCapacity[]): BreakdownRow[] {
  return warehouses.map((w, i) => ({
    sno: i + 1,
    id: w.id,
    name: w.name,
    locationCount: w.locationCount,
    percent: displayPercent(w),
    availableGrams: w.capacityGrams - w.usedGrams,
    status: w.status,
  }));
}

export interface AreaRow {
  id: string;
  label: string;
  capacityGrams: number | null;
  usedGrams: number;
  percent: number | null;
  nearFull: boolean;
}

/** Lines of the "Storage Area Capacity" and "Location Capacity" cards. */
export function toAreaRows(areas: readonly CapacityArea[], thresholdPercent: number | null): AreaRow[] {
  return areas.map((a) => {
    const percent = displayPercent(a);
    return {
      id: a.id,
      label: a.label,
      capacityGrams: a.capacityGrams,
      usedGrams: a.usedGrams,
      percent,
      nearFull: isNearFull(percent, thresholdPercent),
    };
  });
}

/** Lines drawn on the "Location Capacity" card. A display limit, not a business threshold. */
export const LOCATION_CARD_LINES = 5;

/** Active locations that have a capacity: the only ones a utilization can be derived for. */
function withCapacity(locations: readonly LocationFigure[]): (LocationFigure & { capacityGrams: number })[] {
  return locations.filter(
    (l): l is LocationFigure & { capacityGrams: number } => l.isActive && l.capacityGrams !== null && l.capacityGrams > 0,
  );
}

/**
 * "Storage Area Capacity": active locations rolled up by their free-text type (BR-125), grouped
 * case-insensitively and labelled with the first spelling seen. Untyped locations are left out.
 */
export function capacityAreasByType(locations: readonly LocationFigure[]): CapacityArea[] {
  const groups = new Map<string, CapacityArea & { capacityGrams: number }>();
  for (const l of withCapacity(locations)) {
    const label = l.locationType?.trim() ?? '';
    if (label === '') continue;
    const key = label.toLowerCase();
    const g = groups.get(key) ?? { id: `type-${key}`, label, capacityGrams: 0, usedGrams: 0 };
    g.capacityGrams += l.capacityGrams;
    g.usedGrams += l.usedGrams;
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** "Location Capacity": the fullest active locations that have a capacity. */
export function capacityAreasByLocation(locations: readonly LocationFigure[], limit = Number.POSITIVE_INFINITY): CapacityArea[] {
  return withCapacity(locations)
    .map((l) => ({ id: l.id, label: l.name, capacityGrams: l.capacityGrams, usedGrams: l.usedGrams }))
    .sort((a, b) => b.usedGrams / b.capacityGrams - a.usedGrams / a.capacityGrams)
    .slice(0, limit);
}
