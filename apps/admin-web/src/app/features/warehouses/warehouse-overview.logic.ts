/**
 * Pure logic of the Warehouses overview figures: the six network KPIs and the per-warehouse figures
 * of the Super Admin mobile Warehouse Overview. Framework-free so it is unit tested with
 * `node --test` (test/warehouse-overview.logic.test.ts).
 *
 * Why a dash and not 0: a figure that was not read is unknown, and 0 would say "nothing pending".
 * Quantities are summed as integer grams, never floats.
 */
import { WAREHOUSES_STRINGS as S } from './warehouses.strings';

/** One figure source: loaded, loading, failed (Retry applies), or not requested (no permission). */
export type Fetched<T> = { status: 'ok'; data: T } | { status: 'loading' } | { status: 'failed' } | { status: 'off' };

/** A count over one page of a cursor-paged list (no total); `more` makes it a lower bound. */
export interface PageCount {
  count: number;
  more: boolean;
}

export interface BatchFigures {
  batches: PageCount;
  /** Distinct crops among those batches. */
  products: PageCount;
}

/** The `InventoryOverview` fields this screen reads (GET /admin/inventory/overview, BR-116). */
export interface OverviewLike {
  warehouses: readonly { warehouseId: string; availableQtyKg: string }[];
  /** Null when its `system_config` threshold is missing or unusable. */
  lowStockCount: number | null;
  unreconciledVerificationCount: number;
  varianceUnreconciledVerificationCount: number;
}

/** The `WarehouseCapacity` fields this screen reads (GET /warehouses/{id}/capacity, BR-66 / BR-131). */
export interface CapacityLike {
  warehouseId: string;
  capacityKg: string | null;
  utilizationPercent: number | null;
  thresholdPercent: number | null;
}

/** Every per-warehouse source; each one loads, fails and retries on its own. */
export interface WarehouseFigures {
  capacity: Fetched<CapacityLike>;
  batches: Fetched<BatchFigures>;
  pendingReceipts: Fetched<PageCount>;
  transfers: Fetched<number>;
  discrepancies: Fetched<number>;
}

export interface KpiFigures {
  totalAvailable: string;
  batches: string;
  lowStock: string;
  pendingVerification: string;
  inTransit: string;
  discrepancies: string;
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

export function pageCount(count: number, more: boolean): PageCount {
  return { count, more };
}

export function batchFigures(items: readonly { cropId: string }[], more: boolean): BatchFigures {
  return {
    batches: pageCount(items.length, more),
    products: pageCount(new Set(items.map((b) => b.cropId)).size, more),
  };
}

export function countText(n: number | null | undefined): string {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? GROUPING.format(n) : S.DASH;
}

export function pageCountText(c: PageCount): string {
  return c.more ? S.atLeast(countText(c.count)) : countText(c.count);
}

/** Decimal kg string → `1,200.5 kg`, or the dash when absent or unreadable. */
export function kgText(value: string | null | undefined): string {
  const grams = parseKgToGrams(value);
  return grams === null ? S.DASH : S.kg(formatKg(grams));
}

/** The text of one source in its state. */
export function fetchedText<T>(source: Fetched<T>, pick: (data: T) => string): string {
  if (source.status === 'ok') return pick(source.data);
  return source.status === 'loading' ? S.FIGURE_LOADING : S.DASH;
}

/** Network batch count: known only when every warehouse is, so a partial sum is never shown. */
export function sumBatches(figures: readonly Fetched<BatchFigures>[]): Fetched<PageCount> {
  let count = 0;
  let more = false;
  let loading = false;
  for (const f of figures) {
    if (f.status === 'off' || f.status === 'failed') return { status: f.status };
    if (f.status === 'loading') {
      loading = true;
      continue;
    }
    count += f.data.batches.count;
    more = more || f.data.batches.more;
  }
  return loading ? { status: 'loading' } : { status: 'ok', data: pageCount(count, more) };
}

function totalAvailableText(overview: OverviewLike): string {
  let sum = 0;
  for (const row of overview.warehouses) {
    const grams = parseKgToGrams(row.availableQtyKg);
    if (grams === null) return S.DASH;
    sum += grams;
  }
  return S.kg(formatKg(sum));
}

export function kpiFigures(
  overview: Fetched<OverviewLike>,
  inTransit: Fetched<number>,
  batches: Fetched<PageCount>,
): KpiFigures {
  return {
    totalAvailable: fetchedText(overview, totalAvailableText),
    batches: fetchedText(batches, pageCountText),
    lowStock: fetchedText(overview, (o) => countText(o.lowStockCount)),
    pendingVerification: fetchedText(overview, (o) => countText(o.unreconciledVerificationCount)),
    inTransit: fetchedText(inTransit, countText),
    discrepancies: fetchedText(overview, (o) => countText(o.varianceUnreconciledVerificationCount)),
  };
}

export function availableText(overview: Fetched<OverviewLike>, warehouseId: string): string {
  return fetchedText(overview, (o) => kgText(o.warehouses.find((w) => w.warehouseId === warehouseId)?.availableQtyKg));
}

/** Which banners to show: a failed source can be retried, an `off` one cannot. */
export function sourceStatus(sources: readonly Fetched<unknown>[]): { failed: boolean; off: boolean } {
  return {
    failed: sources.some((s) => s.status === 'failed'),
    off: sources.some((s) => s.status === 'off'),
  };
}
