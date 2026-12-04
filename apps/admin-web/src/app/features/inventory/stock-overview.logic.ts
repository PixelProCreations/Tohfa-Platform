/**
 * Pure logic behind Inventory → Stock Overview (one product across all four warehouses, BR-23).
 * No Angular imports, so it is unit-tested directly (apps/admin-web/test/stock-overview.logic.test.ts).
 *
 * Quantities arrive as `Quantity` decimal-kg strings and are handled as integer grams, never floats
 * (the same reason Money is integer paise). Filtering here is convenience only: what a role may see
 * is decided server-side (BR-30).
 */
import { paginate, parseKgToGrams } from './inventory-dashboard.logic';

export interface OverviewWarehouse {
  id: string;
  name: string;
  /** Short code shown in the column header (`OOTY / COO`). */
  code: string;
}

export interface WarehouseStock {
  warehouseId: string;
  /** On-hand stock, `Quantity` kg string. */
  qtyKg: string;
  /** Reorder level for this product at this warehouse; null when none is configured. */
  reorderLevelKg: string | null;
}

export interface OverviewProduct {
  id: string;
  name: string;
  unit: 'KG';
  categoryId: string;
  categoryName: string;
  stocks: readonly WarehouseStock[];
}

/** OUT: nothing on hand. LOW: below the configured reorder level. OK: otherwise. */
export type CellStatus = 'OK' | 'LOW' | 'OUT';
export type RowStatus = 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';

export interface OverviewCell {
  warehouseId: string;
  grams: number;
  status: CellStatus;
}

export interface OverviewRow {
  id: string;
  name: string;
  unit: 'KG';
  categoryId: string;
  categoryName: string;
  /** One cell per warehouse, in the warehouses' order. */
  cells: OverviewCell[];
  totalGrams: number;
  status: RowStatus;
}

/** Empty strings mean "all". */
export interface OverviewFilter {
  query: string;
  warehouseId: string;
  categoryId: string;
  status: '' | RowStatus;
}

export const EMPTY_OVERVIEW_FILTER: Readonly<OverviewFilter> = {
  query: '',
  warehouseId: '',
  categoryId: '',
  status: '',
};

/**
 * Zero is out of stock; below the reorder level is low. With no reorder level configured a stocked
 * cell is never flagged low — there is no hard-coded stand-in threshold (cf. BR-116c).
 */
export function cellStatus(grams: number, reorderGrams: number | null): CellStatus {
  if (grams <= 0) return 'OUT';
  if (reorderGrams !== null && grams < reorderGrams) return 'LOW';
  return 'OK';
}

/** The status of a set of cells: any out → out of stock, else any low → low stock, else in stock. */
function statusOf(cells: readonly OverviewCell[]): RowStatus {
  if (cells.some((c) => c.status === 'OUT')) return 'OUT_OF_STOCK';
  if (cells.some((c) => c.status === 'LOW')) return 'LOW_STOCK';
  return 'IN_STOCK';
}

/** One row per product; a warehouse with no stock record for the product counts as zero. */
export function toOverviewRows(
  products: readonly OverviewProduct[],
  warehouses: readonly OverviewWarehouse[],
): OverviewRow[] {
  return products.map((p) => {
    const cells = warehouses.map((w): OverviewCell => {
      const s = p.stocks.find((x) => x.warehouseId === w.id);
      const grams = parseKgToGrams(s?.qtyKg) ?? 0;
      return { warehouseId: w.id, grams, status: cellStatus(grams, parseKgToGrams(s?.reorderLevelKg)) };
    });
    return {
      id: p.id,
      name: p.name,
      unit: p.unit,
      categoryId: p.categoryId,
      categoryName: p.categoryName,
      cells,
      totalGrams: cells.reduce((acc, c) => acc + c.grams, 0),
      status: statusOf(cells),
    };
  });
}

/**
 * Search matches the product name. A warehouse on its own keeps the products stocked there; a
 * warehouse together with a status judges the status at that warehouse only.
 */
export function filterOverviewRows(rows: readonly OverviewRow[], f: OverviewFilter): OverviewRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (q !== '' && !r.name.toLowerCase().includes(q)) return false;
    if (f.categoryId !== '' && r.categoryId !== f.categoryId) return false;
    const cells = f.warehouseId === '' ? r.cells : r.cells.filter((c) => c.warehouseId === f.warehouseId);
    if (f.status !== '') return cells.length > 0 && statusOf(cells) === f.status;
    if (f.warehouseId !== '') return cells.some((c) => c.grams > 0);
    return true;
  });
}

/** The categories present among the products, once each, sorted by name. */
export function overviewCategoryOptions(products: readonly OverviewProduct[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  for (const p of products) seen.set(p.categoryId, p.categoryName);
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

/** One page (1-based), clamped into range. */
export function pageRows<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  return paginate(rows, page, pageSize);
}

/** The 1-based first and last row numbers shown on a page (`Showing 1 – 10 of 30`). */
export function pageRange(page: number, pageSize: number, total: number): { first: number; last: number } {
  if (total === 0) return { first: 0, last: 0 };
  const p = Math.min(Math.max(1, page), pageCount(total, pageSize));
  return { first: (p - 1) * pageSize + 1, last: Math.min(p * pageSize, total) };
}
