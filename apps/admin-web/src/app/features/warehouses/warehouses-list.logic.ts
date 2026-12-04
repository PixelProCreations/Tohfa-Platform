/**
 * Pure logic of the Warehouses list screen (route `/warehouses`). Framework-free so it is unit
 * tested with `node --test` (test/warehouses-list.logic.test.ts).
 *
 * Quantities arrive as decimal kg strings with 3 decimals (`Warehouse.capacityKg`,
 * `WarehouseCapacity.usedKg`). They are summed as integer grams so a total never picks up float
 * drift; only the final display divides.
 */

/** The `Warehouse` fields this screen reads (docs/openapi.yaml `Warehouse`). */
export interface WarehouseLike {
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB';
  city: string | null;
  isActive: boolean;
  staffCount: number;
}

/** The `WarehouseCapacity` fields this screen reads (GET /warehouses/{id}/capacity, BR-66 / BR-131). */
export interface CapacityLike {
  warehouseId: string;
  usedKg: string;
  utilizationPercent: number | null;
  thresholdPercent: number | null;
}

/**
 * Bar colour of a utilization cell:
 * - `ok`: below the configured near-full threshold (BR-131), green.
 * - `near`: at or above it, the same condition that raises `CAPACITY_NEAR_FULL` (BR-77f).
 * - `unknown`: no threshold configured, so no status is claimed; brand amber.
 * - `none`: no capacity set, so there is no utilization to draw.
 */
export type UtilizationTone = 'ok' | 'near' | 'unknown' | 'none';

export interface WarehouseListRow {
  [key: string]: unknown;
  /** 1-based position in the filtered list (the `#` column). */
  sno: number;
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB';
  city: string | null;
  isActive: boolean;
  staffCount: number;
  /** Null when the capacity call failed or was not allowed. */
  inventoryGrams: number | null;
  utilization: number | null;
  tone: UtilizationTone;
}

export type StatusFilter = '' | 'ACTIVE' | 'INACTIVE';

export interface WarehouseFilters {
  query: string;
  status: StatusFilter;
  /** Exact city, or '' for all. */
  location: string;
}

export interface WarehouseSummary {
  total: number;
  /** Sum of the known inventories, in grams; null when no inventory is known at all. */
  inventoryGrams: number | null;
  /** Mean of the known utilization percentages; null when none is known. */
  avgUtilization: number | null;
  staff: number;
}

const GRAMS_PER_KG = 1000;
const QUANTITY = /^(-?)(\d+)(?:\.(\d{1,3}))?$/;

/** Decimal kg string → integer grams; null for null or an unparseable value. */
export function parseKgToGrams(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const m = QUANTITY.exec(value.trim());
  if (!m) return null;
  const grams = Number(m[2]) * GRAMS_PER_KG + Number((m[3] ?? '').padEnd(3, '0'));
  return m[1] === '-' ? -grams : grams;
}

const GROUPING = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Grams → grouped kg (`20,540`, `1,200.5`); decimals only when they are not zero. */
export function formatKg(grams: number): string {
  const sign = grams < 0 ? '-' : '';
  const abs = Math.abs(grams);
  const whole = Math.trunc(abs / GRAMS_PER_KG);
  const frac = abs % GRAMS_PER_KG;
  const fracText = frac === 0 ? '' : `.${String(frac).padStart(3, '0').replace(/0+$/, '')}`;
  return `${sign}${GROUPING.format(whole)}${fracText}`;
}

const PERCENT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** A percentage as the design prints it: whole numbers (`68`). */
export function formatPercent(value: number): string {
  return PERCENT.format(value);
}

/** The near-full comparison is the API's own (BR-131): at or above the threshold. */
export function utilizationTone(utilization: number | null, threshold: number | null): UtilizationTone {
  if (utilization === null) return 'none';
  if (threshold === null) return 'unknown';
  return utilization >= threshold ? 'near' : 'ok';
}

/** Bar fill width: the utilization clamped to 0..100 for drawing only (the label is never clamped). */
export function barWidth(utilization: number | null): number {
  if (utilization === null) return 0;
  return Math.min(100, Math.max(0, utilization));
}

/** Joins each warehouse with its capacity (by id). A warehouse without one keeps null figures. */
export function toRows(
  warehouses: readonly WarehouseLike[],
  capacities: ReadonlyMap<string, CapacityLike>,
): WarehouseListRow[] {
  return warehouses.map((w, i) => {
    const cap = capacities.get(w.id);
    const utilization = cap?.utilizationPercent ?? null;
    return {
      sno: i + 1,
      id: w.id,
      code: w.code,
      name: w.name,
      type: w.type,
      city: w.city,
      isActive: w.isActive,
      staffCount: w.staffCount,
      inventoryGrams: cap === undefined ? null : parseKgToGrams(cap.usedKg),
      utilization,
      tone: utilizationTone(utilization, cap?.thresholdPercent ?? null),
    };
  });
}

/** Distinct non-empty cities, sorted, for the Location select. */
export function locationOptions(warehouses: readonly WarehouseLike[]): string[] {
  const cities = new Set<string>();
  for (const w of warehouses) {
    const city = w.city?.trim();
    if (city) cities.add(city);
  }
  return [...cities].sort((a, b) => a.localeCompare(b));
}

/**
 * Search (name, code or city, case-insensitive), status and location. Convenience only: the API
 * already scoped the list (BR-30). Rows are renumbered so `#` stays 1..n after filtering.
 */
export function filterRows(rows: readonly WarehouseListRow[], f: WarehouseFilters): WarehouseListRow[] {
  const q = f.query.trim().toLowerCase();
  return rows
    .filter((r) => {
      if (q) {
        const haystack = [r.name, r.code, r.city ?? ''].map((s) => s.toLowerCase());
        if (!haystack.some((s) => s.includes(q))) return false;
      }
      if (f.status === 'ACTIVE' && !r.isActive) return false;
      if (f.status === 'INACTIVE' && r.isActive) return false;
      if (f.location && (r.city ?? '').trim() !== f.location) return false;
      return true;
    })
    .map((r, i) => ({ ...r, sno: i + 1 }));
}

/** The four KPI tiles, over the rows shown (all of them while no filter is set). */
export function summarize(rows: readonly WarehouseListRow[]): WarehouseSummary {
  const inventories = rows.map((r) => r.inventoryGrams).filter((g): g is number => g !== null);
  const utilizations = rows.map((r) => r.utilization).filter((u): u is number => u !== null);
  return {
    total: rows.length,
    inventoryGrams: inventories.length === 0 ? null : inventories.reduce((a, g) => a + g, 0),
    avgUtilization:
      utilizations.length === 0 ? null : utilizations.reduce((a, u) => a + u, 0) / utilizations.length,
    staff: rows.reduce((a, r) => a + r.staffCount, 0),
  };
}

/** One page of rows (1-based page). */
export function paginate<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const start = (Math.max(1, page) - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

/** First and last 1-based positions shown on a page; both 0 for an empty list. */
export function pageRange(total: number, page: number, pageSize: number): { first: number; last: number } {
  if (total === 0) return { first: 0, last: 0 };
  const first = (Math.max(1, page) - 1) * pageSize + 1;
  return { first, last: Math.min(total, first + pageSize - 1) };
}
