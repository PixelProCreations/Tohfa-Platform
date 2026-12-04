/**
 * Pure logic behind Inventory → Warehouse Capacity. No Angular imports, so it is unit-tested
 * directly (apps/admin-web/test/warehouse-capacity.logic.test.ts).
 *
 * Weights are integer grams (see inventory-dashboard.logic.ts `parseKgToGrams`), so every sum is
 * exact and the only rounding is the final whole percent.
 */
import { utilizationPercent } from './inventory-dashboard.logic';

export type StorageKind = 'COLD' | 'DRY';

/** `warehouses.status`-like operating state; only OPERATIONAL is drawn in the design. */
export type WarehouseOperatingStatus = 'OPERATIONAL' | 'MAINTENANCE' | 'CLOSED';

/** Something with a capacity and a used figure. */
export interface CapacityFigure {
  capacityGrams: number;
  usedGrams: number;
  /**
   * MOCK ONLY: the percent the approved design prints where it disagrees with its own grams
   * (see warehouse-capacity.mock.ts). The live API derives the figure (BR-66) and never sends this.
   */
  designPercent?: number;
}

export interface CapacitySection extends CapacityFigure {
  type: StorageKind;
}

export interface WarehouseCapacity extends CapacityFigure {
  id: string;
  name: string;
  status: WarehouseOperatingStatus;
  sections: readonly CapacitySection[];
}

/** A storage-area or storage-location line on the two side cards. */
export interface CapacityArea extends CapacityFigure {
  id: string;
  label: string;
  kind: StorageKind;
}

/** BR-66 utilization as a whole percent (half up), never clamped; null without a capacity. */
export function wholePercent(usedGrams: number, capacityGrams: number | null): number | null {
  const p = utilizationPercent(usedGrams, capacityGrams);
  return p === null ? null : Math.round(p);
}

/** The percent to print: the design's stated figure where the mock carries one, else derived. */
export function displayPercent(f: CapacityFigure): number | null {
  return f.designPercent ?? wholePercent(f.usedGrams, f.capacityGrams);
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

export interface SectionCell {
  capacityGrams: number;
  percent: number | null;
}

/** A warehouse's cold or dry storage as `capacity | utilization`; null when it has none. */
export function sectionCell(w: WarehouseCapacity, type: StorageKind): SectionCell | null {
  const sections = w.sections.filter((s) => s.type === type);
  if (sections.length === 0) return null;
  if (sections.length === 1 && sections[0] !== undefined) {
    return { capacityGrams: sections[0].capacityGrams, percent: displayPercent(sections[0]) };
  }
  const capacityGrams = sections.reduce((acc, s) => acc + s.capacityGrams, 0);
  const usedGrams = sections.reduce((acc, s) => acc + s.usedGrams, 0);
  return { capacityGrams, percent: wholePercent(usedGrams, capacityGrams) };
}

export interface BreakdownRow {
  sno: number;
  id: string;
  name: string;
  cold: SectionCell | null;
  dry: SectionCell | null;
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
    cold: sectionCell(w, 'COLD'),
    dry: sectionCell(w, 'DRY'),
    percent: displayPercent(w),
    availableGrams: w.capacityGrams - w.usedGrams,
    status: w.status,
  }));
}

export interface AreaRow {
  id: string;
  label: string;
  kind: StorageKind;
  capacityGrams: number;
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
      kind: a.kind,
      capacityGrams: a.capacityGrams,
      usedGrams: a.usedGrams,
      percent,
      nearFull: isNearFull(percent, thresholdPercent),
    };
  });
}
