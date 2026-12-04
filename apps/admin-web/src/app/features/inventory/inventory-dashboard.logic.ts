/**
 * Pure logic behind the Inventory & Warehouse dashboard. No Angular imports, so it is unit-tested
 * directly (apps/admin-web/test/inventory-dashboard.logic.test.ts).
 *
 * Quantities arrive as `Quantity` decimal strings (kg, up to 3 decimals; docs/openapi.yaml). They
 * are summed as integer grams, never as floats, for the same reason Money is integer paise.
 */
import { INVENTORY_DASHBOARD_STRINGS as S } from './inventory-dashboard.strings';

/** Grams per kilogram: a `Quantity` has at most three decimals, so grams are exact integers. */
const GRAMS_PER_KG = 1000;
const QUANTITY = /^(-?)(\d{1,9})(?:\.(\d{1,3}))?$/;

/** `'250.000'` → `250000`; anything that is not a `Quantity` → null. */
export function parseKgToGrams(value: string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const m = QUANTITY.exec(value.trim());
  if (!m) return null;
  const whole = Number(m[2]);
  const frac = Number((m[3] ?? '').padEnd(3, '0'));
  const grams = whole * GRAMS_PER_KG + frac;
  return m[1] === '-' ? -grams : grams;
}

/** Sum of the parseable quantities, in grams. */
export function sumKg(values: readonly (string | null | undefined)[]): number {
  return values.reduce<number>((acc, v) => acc + (parseKgToGrams(v) ?? 0), 0);
}

const GROUPING = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** Grams → grouped kg (`4,810`, `1,200.5`); decimals are shown only when they are not zero. */
export function formatKg(grams: number): string {
  const sign = grams < 0 ? '-' : '';
  const abs = Math.abs(grams);
  const whole = Math.trunc(abs / GRAMS_PER_KG);
  const frac = abs % GRAMS_PER_KG;
  const fracText = frac === 0 ? '' : `.${String(frac).padStart(3, '0').replace(/0+$/, '')}`;
  return `${sign}${GROUPING.format(whole)}${fracText}`;
}

/**
 * BR-66: used / capacity x 100, rounded to 2 decimals, never clamped; null without a capacity.
 * Integer grams in, so the only rounding is the final one.
 */
export function utilizationPercent(usedGrams: number, capacityGrams: number | null): number | null {
  if (capacityGrams === null || capacityGrams <= 0) return null;
  return Math.round((usedGrams * 10_000) / capacityGrams) / 100;
}

export type StockStatus = 'LOW_STOCK' | 'REORDER_SOON' | 'IN_STOCK' | 'NOT_CONFIGURED';

/**
 * Both thresholds come from `GET /admin/inventory/overview` → `thresholds`
 * (`system_config.low_stock_threshold_kg` and `critical_stock_threshold_kg`); null when unusable.
 */
export interface StockThresholds {
  lowGrams: number | null;
  criticalGrams: number | null;
}

/**
 * The design's two alert pills mapped onto the two configured thresholds:
 * - below `critical_stock_threshold_kg` (BR-165) → `LOW_STOCK` (red pill "Low Stock");
 * - below `low_stock_threshold_kg` (BR-77e) but not critical → `REORDER_SOON` (amber pill);
 * - neither threshold usable → `NOT_CONFIGURED` (BR-116c: no hard-coded stand-in).
 */
export function classifyStock(grams: number, t: StockThresholds): StockStatus {
  if (t.lowGrams === null && t.criticalGrams === null) return 'NOT_CONFIGURED';
  if (t.criticalGrams !== null && grams < t.criticalGrams) return 'LOW_STOCK';
  if (t.lowGrams !== null && grams < t.lowGrams) return 'REORDER_SOON';
  return 'IN_STOCK';
}

/** The fields of `Batch` (docs/openapi.yaml) the dashboard reads. `qtyAvailable` is the legacy name. */
export interface BatchLike {
  id: string;
  warehouseId: string;
  cropId: string;
  cropName?: string | undefined;
  grade: string;
  qtyAvailableKg?: string | undefined;
  qtyAvailable?: string | undefined;
  receivedOn: string;
  status: string;
}

/** One warehouse + crop + grade group of ACTIVE batches — the BR-77e low-stock grouping. */
export type InventoryItem = {
  key: string;
  warehouseId: string;
  warehouseName: string;
  cropId: string;
  cropName: string;
  grade: string;
  stockGrams: number;
  batchCount: number;
  /** Latest `receivedOn` (YYYY-MM-DD) of the group's batches. */
  lastUpdated: string;
  latestBatchId: string;
  status: StockStatus;
  /** `crop_master.category_id`; null until `withCategories` names it (Batch carries no category). */
  categoryId: string | null;
  categoryName: string | null;
};

const SEVERITY: Readonly<Record<StockStatus, number>> = {
  LOW_STOCK: 0,
  REORDER_SOON: 1,
  IN_STOCK: 2,
  NOT_CONFIGURED: 3,
};

/**
 * Groups ACTIVE batches by warehouse, crop and grade (BR-24a: one figure per group). Uses on-hand
 * `qtyAvailableKg`, which is what `GET /admin/batches` returns; the overview's per-warehouse total
 * is the BR-100 free shelf, so the two can differ by cart holds.
 */
export function aggregateItems(
  batches: readonly BatchLike[],
  warehouseNames: ReadonlyMap<string, string>,
  thresholds: StockThresholds,
): InventoryItem[] {
  const groups = new Map<string, InventoryItem>();
  for (const b of batches) {
    if (b.status !== 'ACTIVE') continue;
    const grams = parseKgToGrams(b.qtyAvailableKg ?? b.qtyAvailable) ?? 0;
    const key = `${b.warehouseId}|${b.cropId}|${b.grade}`;
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, {
        key,
        warehouseId: b.warehouseId,
        warehouseName: warehouseNames.get(b.warehouseId) ?? b.warehouseId,
        cropId: b.cropId,
        cropName: b.cropName ?? b.cropId,
        grade: b.grade,
        stockGrams: grams,
        batchCount: 1,
        lastUpdated: b.receivedOn,
        latestBatchId: b.id,
        status: 'IN_STOCK',
        categoryId: null,
        categoryName: null,
      });
      continue;
    }
    existing.stockGrams += grams;
    existing.batchCount += 1;
    if (b.receivedOn > existing.lastUpdated) {
      existing.lastUpdated = b.receivedOn;
      existing.latestBatchId = b.id;
    }
  }
  const items = [...groups.values()];
  for (const item of items) item.status = classifyStock(item.stockGrams, thresholds);
  return items.sort(
    (a, b) => a.cropName.localeCompare(b.cropName) || a.warehouseName.localeCompare(b.warehouseName),
  );
}

export interface CropCategory {
  categoryId: string;
  categoryName: string;
}

/**
 * Names each item's crop category from the crop taxonomy (`crop_master.category_id` →
 * `categories.name`). Crops the taxonomy does not know stay uncategorised rather than guessed.
 */
export function withCategories(
  items: readonly InventoryItem[],
  byCrop: ReadonlyMap<string, CropCategory>,
): InventoryItem[] {
  return items.map((i) => {
    const c = byCrop.get(i.cropId);
    return { ...i, categoryId: c?.categoryId ?? null, categoryName: c?.categoryName ?? null };
  });
}

/** The categories present among the items, once each, sorted by name (the category filter). */
export function categoryOptions(items: readonly InventoryItem[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const i of items) {
    if (i.categoryId !== null && i.categoryName !== null) seen.set(i.categoryId, i.categoryName);
  }
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export interface ItemFilter {
  /** '' for all warehouses. */
  warehouseId: string;
  query: string;
  /** '' or absent for all categories. */
  categoryId?: string;
}

/** Convenience filtering only: what a role may see was already decided by the API (BR-30). */
export function filterItems(items: readonly InventoryItem[], f: ItemFilter): InventoryItem[] {
  const q = f.query.trim().toLowerCase();
  return items.filter(
    (i) =>
      (f.warehouseId === '' || i.warehouseId === f.warehouseId) &&
      (!f.categoryId || i.categoryId === f.categoryId) &&
      (q === '' || i.cropName.toLowerCase().includes(q) || i.warehouseName.toLowerCase().includes(q)),
  );
}

/** Items that need restocking: Low Stock first, then Reorder Soon; smallest stock first. */
export function stockAlerts(items: readonly InventoryItem[], limit: number): InventoryItem[] {
  return items
    .filter((i) => i.status === 'LOW_STOCK' || i.status === 'REORDER_SOON')
    .sort((a, b) => SEVERITY[a.status] - SEVERITY[b.status] || a.stockGrams - b.stockGrams)
    .slice(0, limit);
}

export interface QuickLink {
  icon: string;
  label: string;
  /** Null when the admin console has no screen for it yet (rendered disabled with the reason). */
  route: string | null;
  /** A `docs/rbac.json` code; the tile is hidden without it. UI gating only. */
  permission: string;
}

/** The dashboard's Quick Links, in design order, before the caller's permissions are applied. */
export const INVENTORY_QUICK_LINKS: readonly QuickLink[] = [
  { icon: 'receipt_long', label: S.QL_STOCK_LEDGER, route: '/inventory/stock', permission: 'inventory.stock_ledger.view_own' },
  { icon: 'swap_horiz', label: S.QL_TRANSFERS, route: '/transfers', permission: 'transfer.inter_warehouse.view' },
  { icon: 'warehouse', label: S.QL_STORAGE_LOCATIONS, route: '/inventory/storage-locations', permission: 'inventory.batch.view' },
  { icon: 'autorenew', label: S.QL_CAPACITY, route: '/inventory/capacity', permission: 'warehouse.all.view' },
  { icon: 'error', label: S.QL_ISSUES, route: null, permission: 'warehouse.issue.view' },
  { icon: 'download', label: S.QL_RECEIVE, route: '/goods-receipts', permission: 'inventory.goods_receipt.record' },
  { icon: 'add', label: S.QL_CASH_TOPUP, route: '/wallet/cash-topup', permission: 'wallet.cash_topup.process' },
  { icon: 'balance', label: S.QL_DAILY_SUMMARY, route: null, permission: 'finance.cash_close.manage' },
  { icon: 'history', label: S.QL_TOPUP_HISTORY, route: null, permission: 'wallet.cash_topup.process' },
  { icon: 'inventory_2', label: S.QL_STOCK_OVERVIEW, route: '/inventory/overview', permission: 'inventory.batch.view' },
];

/** One page (1-based); a page past the end clamps to the last page. */
export function paginate<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const last = Math.max(1, Math.ceil(rows.length / pageSize));
  const p = Math.min(Math.max(1, page), last);
  return rows.slice((p - 1) * pageSize, p * pageSize);
}
