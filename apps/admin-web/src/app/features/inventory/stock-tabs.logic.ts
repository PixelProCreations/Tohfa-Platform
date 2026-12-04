/**
 * Pure logic behind the inventory shell's Stock, Ledger and Verify tabs and the Stock Physical
 * Count & Adjustment screen. No Angular imports, so it is unit-tested directly
 * (apps/admin-web/test/stock-tabs.logic.test.ts).
 *
 * Quantities arrive as `Quantity` decimal-kg strings and are handled as integer grams, never floats
 * (the same reason Money is integer paise). Filtering here is convenience only: what a role may see
 * is decided server-side (BR-30).
 */
import { paginate, parseKgToGrams } from './inventory-dashboard.logic';

// ---------------------------------------------------------------- Stock

export interface StockWarehouse {
  id: string;
  name: string;
  /** The main (Ooty) warehouse is drawn in the info colour in design 25. */
  isMain: boolean;
}

/** One crop + grade at one warehouse (real: aggregated from `GET /admin/batches`). */
export interface StockItem {
  id: string;
  cropId: string;
  cropName: string;
  grade: string;
  warehouseId: string;
  warehouseName: string;
  availableKg: string;
  reservedKg: string;
  allocatedKg: string;
  batchCodes: readonly string[];
  lastUpdatedAt: string;
}

export type StockHealth = 'HEALTHY' | 'LOW' | 'OUT';

export interface StockRow extends StockItem {
  availableGrams: number;
  reservedGrams: number;
  allocatedGrams: number;
  health: StockHealth;
}

/** Empty strings mean "all". */
export interface StockFilter {
  query: string;
  warehouseId: string;
  grade: string;
  health: '' | StockHealth;
}

export const EMPTY_STOCK_FILTER: Readonly<StockFilter> = { query: '', warehouseId: '', grade: '', health: '' };

/**
 * BR-165: nothing available is out of stock; below `system_config.low_stock_threshold_kg` is low.
 * With no threshold configured a stocked row is never flagged — there is no stand-in constant.
 */
export function stockHealth(availableGrams: number, lowThresholdGrams: number | null): StockHealth {
  if (availableGrams <= 0) return 'OUT';
  if (lowThresholdGrams !== null && availableGrams < lowThresholdGrams) return 'LOW';
  return 'HEALTHY';
}

export function toStockRows(items: readonly StockItem[], lowThresholdKg: string | null): StockRow[] {
  const threshold = parseKgToGrams(lowThresholdKg);
  return items.map((i) => {
    const availableGrams = parseKgToGrams(i.availableKg) ?? 0;
    return {
      ...i,
      availableGrams,
      reservedGrams: parseKgToGrams(i.reservedKg) ?? 0,
      allocatedGrams: parseKgToGrams(i.allocatedKg) ?? 0,
      health: stockHealth(availableGrams, threshold),
    };
  });
}

/** Search matches the crop name or any batch code. */
export function filterStockRows(rows: readonly StockRow[], f: StockFilter): StockRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (q !== '' && !r.cropName.toLowerCase().includes(q) && !r.batchCodes.some((b) => b.toLowerCase().includes(q))) {
      return false;
    }
    if (f.warehouseId !== '' && r.warehouseId !== f.warehouseId) return false;
    if (f.grade !== '' && r.grade !== f.grade) return false;
    if (f.health !== '' && r.health !== f.health) return false;
    return true;
  });
}

export interface StockKpis {
  total: number;
  healthy: number;
  low: number;
  out: number;
}

export function stockKpis(rows: readonly StockRow[]): StockKpis {
  return {
    total: rows.length,
    healthy: rows.filter((r) => r.health === 'HEALTHY').length,
    low: rows.filter((r) => r.health === 'LOW').length,
    out: rows.filter((r) => r.health === 'OUT').length,
  };
}

/** RFC 4180 CSV: fields with a comma, quote or newline are quoted, quotes doubled. */
export function toCsv(lines: readonly (readonly string[])[]): string {
  const field = (v: string): string => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return lines.map((l) => l.map(field).join(',')).join('\r\n');
}

// ---------------------------------------------------------------- Ledger

/**
 * The movement types design 26 draws. SPEC GAP: the database enum `stock_movement_type` has
 * RECEIPT / SALE / TRANSFER_* / ADJUSTMENT / WASTAGE / RETURN_IN / RESERVATION / RELEASE; the
 * design's DISPATCH, ALLOCATION_ONLINE and RESERVATION_HOLD have to be mapped when this goes live.
 */
export type MovementType = 'RECEIPT' | 'DISPATCH' | 'ALLOCATION_ONLINE' | 'RESERVATION_HOLD';
export const MOVEMENT_TYPES: readonly MovementType[] = ['RECEIPT', 'DISPATCH', 'ALLOCATION_ONLINE', 'RESERVATION_HOLD'];

/** IN adds on-hand stock, OUT removes it, HOLD earmarks stock without moving it. */
export type MovementDirection = 'IN' | 'OUT' | 'HOLD';
export const MOVEMENT_DIRECTION: Readonly<Record<MovementType, MovementDirection>> = {
  RECEIPT: 'IN',
  DISPATCH: 'OUT',
  ALLOCATION_ONLINE: 'HOLD',
  RESERVATION_HOLD: 'HOLD',
};

export type LedgerRefKind = 'BATCH' | 'GR' | 'ORDER' | 'ALLOC';

export interface LedgerRef {
  kind: LedgerRefKind;
  code: string;
}

export interface LedgerMovement {
  id: string;
  warehouseId: string;
  cropId: string;
  cropName: string;
  grade: string;
  movementType: MovementType;
  refs: readonly LedgerRef[];
  occurredAt: string;
  /** Unsigned magnitude, `Quantity` kg string. */
  qtyKg: string;
  /** The crop's balance after this movement, as the ledger reports it. */
  runningBalanceKg: string;
}

export interface LedgerRow extends LedgerMovement {
  direction: MovementDirection;
  signedGrams: number;
  balanceGrams: number;
}

/** BR-37: the ledger is the only thing that moves stock; outflows are negative. */
export function signedQuantityGrams(type: MovementType, grams: number): number {
  return MOVEMENT_DIRECTION[type] === 'OUT' ? -Math.abs(grams) : Math.abs(grams);
}

export function toLedgerRows(movements: readonly LedgerMovement[]): LedgerRow[] {
  return movements.map((m) => ({
    ...m,
    direction: MOVEMENT_DIRECTION[m.movementType],
    signedGrams: signedQuantityGrams(m.movementType, parseKgToGrams(m.qtyKg) ?? 0),
    balanceGrams: parseKgToGrams(m.runningBalanceKg) ?? 0,
  }));
}

/** `from` / `to` are inclusive `YYYY-MM-DD` Asia/Kolkata dates; empty means open. */
export interface LedgerFilter {
  query: string;
  movementType: '' | MovementType;
  from: string;
  to: string;
}

export const EMPTY_LEDGER_FILTER: Readonly<LedgerFilter> = { query: '', movementType: '', from: '', to: '' };

export function filterLedgerRows(rows: readonly LedgerRow[], warehouseId: string, f: LedgerFilter): LedgerRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (warehouseId !== '' && r.warehouseId !== warehouseId) return false;
    if (q !== '' && !r.cropName.toLowerCase().includes(q) && !r.refs.some((x) => x.code.toLowerCase().includes(q))) {
      return false;
    }
    if (f.movementType !== '' && r.movementType !== f.movementType) return false;
    const day = istDate(r.occurredAt);
    if (f.from !== '' && day < f.from) return false;
    if (f.to !== '' && day > f.to) return false;
    return true;
  });
}

// ---------------------------------------------------------------- Verify / physical count

/** A crop + grade batch that can be counted at a warehouse. */
export interface VerifyProduct {
  id: string;
  warehouseId: string;
  cropId: string;
  cropName: string;
  grade: string;
  batchCode: string;
  storageLocation: string;
  /** Ledger-derived balance (`qty_available`), `Quantity` kg string. */
  systemQtyKg: string;
}

/** Mirrors `StockVerification` in docs/openapi.yaml (BR-107). */
export interface VerificationRecord {
  id: string;
  warehouseId: string;
  productId: string;
  cropName: string;
  grade: string;
  countedAt: string;
  systemQtyKg: string;
  countedQtyKg: string;
  status: 'RECORDED' | 'RECONCILED' | 'DISPUTED';
  adjustmentStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | null;
}

export type VerificationDisplay = 'PENDING_REVIEW' | 'MATCHED' | 'COMPLETED' | 'REJECTED' | 'DISPUTED';

export interface VerificationRow extends VerificationRecord {
  systemGrams: number;
  countedGrams: number;
  varianceGrams: number;
  display: VerificationDisplay;
}

/** BR-107: variance = counted - system. */
export function varianceGrams(countedGrams: number, systemGrams: number): number {
  return countedGrams - systemGrams;
}

/** BR-107: a matching count is RECONCILED (nothing to reconcile), any other RECORDED. */
export function countStatus(countedGrams: number, systemGrams: number): 'RECONCILED' | 'RECORDED' {
  return countedGrams === systemGrams ? 'RECONCILED' : 'RECORDED';
}

/**
 * BR-107 step 3: a non-zero variance becomes an adjustment of exactly that size; zero raises none.
 * (The API's adjustment type is `COUNT_CORRECTION`; UP / DOWN is the design's label for its sign.)
 */
export function adjustmentDirection(variance: number): 'ADJUSTMENT_UP' | 'ADJUSTMENT_DOWN' | null {
  if (variance < 0) return 'ADJUSTMENT_DOWN';
  if (variance > 0) return 'ADJUSTMENT_UP';
  return null;
}

/**
 * What the history table shows. BR-107 "RECONCILED" only means the variance is in the adjustment
 * workflow, so a pending adjustment (BR-37: someone else must approve) is still Pending Review.
 */
export function verificationDisplay(r: VerificationRecord): VerificationDisplay {
  if (r.status === 'DISPUTED') return 'DISPUTED';
  const variance = varianceGrams(parseKgToGrams(r.countedQtyKg) ?? 0, parseKgToGrams(r.systemQtyKg) ?? 0);
  if (variance === 0) return 'MATCHED';
  if (r.adjustmentStatus === 'APPROVED') return 'COMPLETED';
  if (r.adjustmentStatus === 'REJECTED') return 'REJECTED';
  return 'PENDING_REVIEW';
}

export function toVerificationRows(records: readonly VerificationRecord[]): VerificationRow[] {
  return records.map((r) => {
    const systemGrams = parseKgToGrams(r.systemQtyKg) ?? 0;
    const countedGrams = parseKgToGrams(r.countedQtyKg) ?? 0;
    return { ...r, systemGrams, countedGrams, varianceGrams: varianceGrams(countedGrams, systemGrams), display: verificationDisplay(r) };
  });
}

const COUNT_INPUT = /^\d{1,9}(?:\.\d{1,3})?$/;

/** BR-107a: a count is a non-negative decimal kg string with at most 3 decimals; else null. */
export function parseCountInput(text: string): number | null {
  const t = text.trim();
  return COUNT_INPUT.test(t) ? parseKgToGrams(t) : null;
}

/** Grams → the input's `95.000` form. */
export function formatCountInput(grams: number): string {
  const abs = Math.abs(grams);
  return `${grams < 0 ? '-' : ''}${Math.trunc(abs / 1000)}.${String(abs % 1000).padStart(3, '0')}`;
}

export function toggleChecklist<T extends { id: string; checked: boolean }>(items: readonly T[], id: string): T[] {
  return items.map((i) => (i.id === id ? { ...i, checked: !i.checked } : i));
}

// ---------------------------------------------------------------- Dates

/** Every date on these screens is shown in the platform's time zone. */
const TZ = 'Asia/Kolkata';
const DAY_PARTS = new Intl.DateTimeFormat('en-US', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ });
const TIME = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: TZ });
const ISO_PARTS = new Intl.DateTimeFormat('en-US', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TZ });
const UTC_DAY_PARTS = new Intl.DateTimeFormat('en-US', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

function parts(fmt: Intl.DateTimeFormat, d: Date): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(d)) out[p.type] = p.value;
  return out;
}

/** `24 Sep 2026` */
function dayText(fmt: Intl.DateTimeFormat, d: Date): string {
  const p = parts(fmt, d);
  return `${p['day'] ?? ''} ${p['month'] ?? ''} ${p['year'] ?? ''}`;
}

/** `24 Sep 2026, 10:54 AM` */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${dayText(DAY_PARTS, d)}, ${TIME.format(d)}`;
}

/** `24 Sep` */
export function formatDayMonth(iso: string): string {
  const p = parts(DAY_PARTS, new Date(iso));
  return `${p['day'] ?? ''} ${p['month'] ?? ''}`;
}

/** The Asia/Kolkata calendar date of an instant, `YYYY-MM-DD`. */
export function istDate(iso: string): string {
  const p = parts(ISO_PARTS, new Date(iso));
  return `${p['year'] ?? ''}-${p['month'] ?? ''}-${p['day'] ?? ''}`;
}

/** `2026-09-01` → `01 Sep 2026` (a calendar date, no time zone shift). */
export function formatDay(ymd: string): string {
  return dayText(UTC_DAY_PARTS, new Date(`${ymd}T00:00:00Z`));
}

// ---------------------------------------------------------------- Paging

export const PAGE_SIZE_OPTIONS: readonly number[] = [10, 25, 50];

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function pageRows<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  return paginate(rows, page, pageSize);
}

/** The 1-based first and last row numbers shown on a page, clamped into range. */
export function pageRange(page: number, pageSize: number, total: number): { first: number; last: number } {
  if (total === 0) return { first: 0, last: 0 };
  const p = Math.min(Math.max(1, page), pageCount(total, pageSize));
  return { first: (p - 1) * pageSize + 1, last: Math.min(p * pageSize, total) };
}
