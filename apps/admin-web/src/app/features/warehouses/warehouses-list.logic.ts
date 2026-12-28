/**
 * Pure logic of the Warehouses list screen (route `/warehouses`). Framework-free so it is unit
 * tested with `node --test` (test/warehouses-list.logic.test.ts).
 *
 * Quantities arrive as decimal kg strings with 3 decimals (`WarehouseCapacity.capacityKg`,
 * `InventoryOverview.warehouses[].availableQtyKg`). They are summed as integer grams so a total never picks up float
 * drift; only the final display divides.
 */
import {
  availableText,
  countText,
  fetchedText,
  kgText,
  pageCountText,
  type Fetched,
  type OverviewLike,
  type WarehouseFigures,
} from './warehouse-overview.logic';

export { formatKg, parseKgToGrams } from './warehouse-overview.logic';

/** The `Warehouse` fields this screen reads (docs/openapi.yaml `Warehouse`). */
export interface WarehouseLike {
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB';
  city: string | null;
  isActive: boolean;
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
  id: string;
  code: string;
  name: string;
  type: 'MAIN' | 'SUB';
  city: string | null;
  isActive: boolean;
  /** The capacity read failed: the cell says so instead of a dash (as mobile's card does). */
  capacityFailed: boolean;
  capacity: string;
  utilization: number | null;
  tone: UtilizationTone;
  products: string;
  batches: string;
  available: string;
  pendingReceipts: string;
  transfers: string;
  discrepancies: string;
}

/** Every per-warehouse source before its request starts. */
export const LOADING_FIGURES: WarehouseFigures = {
  capacity: { status: 'loading' },
  batches: { status: 'loading' },
  pendingReceipts: { status: 'loading' },
  transfers: { status: 'loading' },
  discrepancies: { status: 'loading' },
};

export type StatusFilter = '' | 'ACTIVE' | 'INACTIVE';

export interface WarehouseFilters {
  query: string;
  status: StatusFilter;
  /** Exact city, or '' for all. */
  location: string;
}

const PERCENT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** A percentage as the API sends it (up to 2 decimals), so 89.6 never reads as a 90 threshold reached. */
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

/** Mobile's order: active first, MAIN before SUB, then by name. */
export function sortWarehouses<T extends WarehouseLike>(warehouses: readonly T[]): T[] {
  return [...warehouses].sort((a, b) => {
    if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
    if (a.type !== b.type) return a.type === 'MAIN' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

/** Joins each warehouse with its figures (by id). Every figure degrades on its own. */
export function toRows(
  warehouses: readonly WarehouseLike[],
  overview: Fetched<OverviewLike>,
  figuresById: Readonly<Record<string, WarehouseFigures>>,
): WarehouseListRow[] {
  return warehouses.map((w) => {
    const f = figuresById[w.id] ?? LOADING_FIGURES;
    const capacity = f.capacity.status === 'ok' ? f.capacity.data : null;
    const utilization = capacity?.utilizationPercent ?? null;
    return {
      id: w.id,
      code: w.code,
      name: w.name,
      type: w.type,
      city: w.city,
      isActive: w.isActive,
      capacityFailed: f.capacity.status === 'failed',
      capacity: fetchedText(f.capacity, (c) => kgText(c.capacityKg)),
      utilization,
      tone: utilizationTone(utilization, capacity?.thresholdPercent ?? null),
      products: fetchedText(f.batches, (b) => pageCountText(b.products)),
      batches: fetchedText(f.batches, (b) => pageCountText(b.batches)),
      available: availableText(overview, w.id),
      pendingReceipts: fetchedText(f.pendingReceipts, pageCountText),
      transfers: fetchedText(f.transfers, countText),
      discrepancies: fetchedText(f.discrepancies, countText),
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
 * already scoped the list (BR-30).
 */
export function filterRows(rows: readonly WarehouseListRow[], f: WarehouseFilters): WarehouseListRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (q) {
      const haystack = [r.name, r.code, r.city ?? ''].map((s) => s.toLowerCase());
      if (!haystack.some((s) => s.includes(q))) return false;
    }
    if (f.status === 'ACTIVE' && !r.isActive) return false;
    if (f.status === 'INACTIVE' && r.isActive) return false;
    if (f.location && (r.city ?? '').trim() !== f.location) return false;
    return true;
  });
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
