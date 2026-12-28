/**
 * Pure logic behind the inventory shell's Stock and Ledger tabs (and the count helpers, dates and
 * paging the Verify tab and Physical Count share). No Angular imports, so it is unit-tested directly
 * (apps/admin-web/test/stock-tabs.logic.test.ts).
 *
 * Mirrors the Super Admin mobile mapping (Dev: apps/mobile/src/roles/admin/screens/warehouse/
 * inventory/mappers.ts). Quantities arrive as `Quantity` decimal-kg strings and are handled as
 * integer grams, never floats. A figure the API did not send stays null (drawn as a dash), never 0.
 * Filtering here is convenience only: what a role may see is decided server-side (BR-30).
 */
import { EMPTY, expand, reduce, type Observable } from 'rxjs';
import type { CursorPage } from '../approvals/approvals.logic';
import { paginate, parseKgToGrams } from './inventory-dashboard.logic';

function nonBlank(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function grams(value: unknown): number | null {
  return typeof value === 'string' || typeof value === 'number' ? parseKgToGrams(String(value)) : null;
}

/** A short reference for a uuid the API has no human code for (`3F2A9C1B`). */
export function shortRef(id: string): string {
  return id.replace(/-/g, '').slice(0, 8).toUpperCase();
}

// ---------------------------------------------------------------- Reading every page

/** The largest page the spec allows (LimitParam), so a walk needs the fewest calls. */
export const WALK_PAGE_LIMIT = 100;
/** Guard against a server cursor that never ends; not a business limit (mobile WALK_MAX_PAGES). */
export const WALK_MAX_PAGES = 50;

export interface Walked<T> {
  items: T[];
  /** False when the walk stopped at the page cap, so totals may be partial. */
  complete: boolean;
}

/** Follows a cursor to the end. Totals need every row, so a failed page fails the whole walk. */
export function collectPages<T>(
  fetchPage: (cursor: string | undefined) => Observable<CursorPage<T>>,
  maxPages: number = WALK_MAX_PAGES,
): Observable<Walked<T>> {
  const next = (p: CursorPage<T>): string | null => (p.page.hasMore ? p.page.nextCursor : null);
  return fetchPage(undefined).pipe(
    expand((p, i) => {
      const cursor = next(p);
      return cursor !== null && i + 1 < maxPages ? fetchPage(cursor) : EMPTY;
    }),
    reduce<CursorPage<T>, Walked<T>>((acc, p) => ({ items: [...acc.items, ...p.items], complete: next(p) === null }), {
      items: [],
      complete: true,
    }),
  );
}

// ---------------------------------------------------------------- Stock

/** docs/openapi.yaml `Grade`, in its order. */
export const STOCK_GRADES: readonly string[] = ['GRADE_1', 'GRADE_2', 'GRADE_3', 'REJECT'];

export interface StockWarehouse {
  id: string;
  name: string;
  /** `Warehouse.type` MAIN is drawn in the info colour in design 25. */
  isMain: boolean;
}

/** The `Batch` fields these screens read (admin-only traceability fields are not needed here, BR-16). */
export interface BatchDto {
  id: string;
  batchCode: string;
  warehouseId: string;
  cropId: string;
  cropName?: string | undefined;
  grade: string;
  qtyAvailableKg: string;
  /** In docs/openapi.yaml, but the API does not send it today. */
  qtyReservedKg?: string | undefined;
  storageLocation?: string | null | undefined;
  receivedOn?: string | undefined;
  expiryOn?: string | null | undefined;
  status: string;
}

/** The `Allocation` fields the Allocated column sums. */
export interface AllocationDto {
  warehouseId: string;
  cropId: string;
  grade: string;
  allocatedQtyKg: string;
}

export type StockHealth = 'HEALTHY' | 'LOW' | 'OUT';

/** One crop + grade at one warehouse (the BR-77e grouping), over its ACTIVE batches. */
export interface StockRow {
  id: string;
  cropId: string;
  /** Null when the API carried no name: never the uuid, never a guess. */
  cropName: string | null;
  grade: string;
  warehouseId: string;
  warehouseName: string | null;
  availableGrams: number;
  reservedGrams: number | null;
  allocatedGrams: number | null;
  batches: { id: string; batchCode: string }[];
  storageLocations: string[];
  /** Latest `receivedOn` (YYYY-MM-DD); the API has no "last updated" time for stock. */
  lastReceivedOn: string | null;
  /** False when a batch quantity could not be read, so the total is short. */
  complete: boolean;
  health: StockHealth;
}

export function stockGroupKey(warehouseId: string, cropId: string, grade: string): string {
  return `${warehouseId}|${cropId}|${grade}`;
}

/**
 * BR-165: nothing available is out of stock; below `system_config.low_stock_threshold_kg` is low.
 * With no threshold configured a stocked row is never flagged: there is no stand-in constant.
 */
export function stockHealth(availableGrams: number, lowThresholdGrams: number | null): StockHealth {
  if (availableGrams <= 0) return 'OUT';
  if (lowThresholdGrams !== null && availableGrams < lowThresholdGrams) return 'LOW';
  return 'HEALTHY';
}

/** Group key -> allocated grams over every channel row (BR-12). */
export function allocatedByGroup(rows: readonly AllocationDto[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const key = stockGroupKey(r.warehouseId, r.cropId, r.grade);
    totals.set(key, (totals.get(key) ?? 0) + (grams(r.allocatedQtyKg) ?? 0));
  }
  return totals;
}

export interface AggregateOptions {
  warehouseNames: ReadonlyMap<string, string>;
  lowThresholdKg: string | null;
  /** allocatedByGroup(), or null when the allocations were not readable. */
  allocated: ReadonlyMap<string, number> | null;
}

export function aggregateStock(batches: readonly BatchDto[], o: AggregateOptions): StockRow[] {
  const threshold = parseKgToGrams(o.lowThresholdKg);
  const groups = new Map<string, StockRow>();
  for (const b of batches) {
    if (b.status !== 'ACTIVE') continue;
    const id = stockGroupKey(b.warehouseId, b.cropId, b.grade);
    let row = groups.get(id);
    if (row === undefined) {
      row = {
        id,
        cropId: b.cropId,
        cropName: null,
        grade: b.grade,
        warehouseId: b.warehouseId,
        warehouseName: o.warehouseNames.get(b.warehouseId) ?? null,
        availableGrams: 0,
        reservedGrams: 0,
        allocatedGrams: o.allocated === null ? null : (o.allocated.get(id) ?? 0),
        batches: [],
        storageLocations: [],
        lastReceivedOn: null,
        complete: true,
        health: 'OUT',
      };
      groups.set(id, row);
    }
    row.cropName ??= nonBlank(b.cropName);
    const available = grams(b.qtyAvailableKg);
    if (available === null) row.complete = false;
    else row.availableGrams += available;
    const reserved = grams(b.qtyReservedKg);
    row.reservedGrams = row.reservedGrams === null || reserved === null ? null : row.reservedGrams + reserved;
    row.batches.push({ id: b.id, batchCode: b.batchCode });
    const location = nonBlank(b.storageLocation);
    if (location !== null && !row.storageLocations.includes(location)) row.storageLocations.push(location);
    const received = nonBlank(b.receivedOn);
    if (received !== null && (row.lastReceivedOn === null || received > row.lastReceivedOn)) row.lastReceivedOn = received;
  }
  const rows = [...groups.values()];
  for (const row of rows) row.health = stockHealth(row.availableGrams, threshold);
  return rows.sort(
    (a, b) =>
      b.availableGrams - a.availableGrams ||
      (a.cropName ?? '').localeCompare(b.cropName ?? '') ||
      a.grade.localeCompare(b.grade),
  );
}

/** cropId -> name; counts, ledger rows and alerts carry only the crop uuid. */
export function cropNamesOf(batches: readonly { cropId: string; cropName?: string | null | undefined }[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const b of batches) {
    const name = nonBlank(b.cropName);
    if (name !== null && !names.has(b.cropId)) names.set(b.cropId, name);
  }
  return names;
}

/** Empty strings mean "all". */
export interface StockFilter {
  query: string;
  warehouseId: string;
  grade: string;
  health: '' | StockHealth;
  storageLocation: string;
}

export const EMPTY_STOCK_FILTER: Readonly<StockFilter> = { query: '', warehouseId: '', grade: '', health: '', storageLocation: '' };

/** Search matches the crop name or any batch code. */
export function filterStockRows(rows: readonly StockRow[], f: StockFilter): StockRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (q === '' || (r.cropName ?? '').toLowerCase().includes(q) || r.batches.some((b) => b.batchCode.toLowerCase().includes(q))) &&
      (f.warehouseId === '' || r.warehouseId === f.warehouseId) &&
      (f.grade === '' || r.grade === f.grade) &&
      (f.health === '' || r.health === f.health) &&
      (f.storageLocation === '' || r.storageLocations.includes(f.storageLocation)),
  );
}

export interface StockKpis {
  total: number;
  healthy: number;
  low: number;
  out: number;
}

export function stockKpis(rows: readonly StockRow[]): StockKpis {
  const count = (h: StockHealth): number => rows.filter((r) => r.health === h).length;
  return { total: rows.length, healthy: count('HEALTHY'), low: count('LOW'), out: count('OUT') };
}

/**
 * RFC 4180 CSV: fields with a comma, quote or newline are quoted, quotes doubled. A name starting
 * with `=`, `+` or `@` gets a leading apostrophe so a spreadsheet does not run it as a formula.
 */
export function toCsv(lines: readonly (readonly string[])[]): string {
  const field = (v: string): string => {
    const safe = /^[=+@\t]/.test(v) ? `'${v}` : v;
    return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return lines.map((l) => l.map(field).join(',')).join('\r\n');
}

// ---------------------------------------------------------------- Low stock (LOW_STOCK alerts, BR-77)

/** The `AlertItem` fields read here. */
export interface AlertDto {
  itemKey: string;
  type: string;
  warehouseId: string;
  params: Readonly<Record<string, string | number | boolean | null>>;
}

export interface LowStockRow {
  id: string;
  cropId: string;
  cropName: string | null;
  grade: string;
  warehouseId: string;
  availableGrams: number | null;
  /** `system_config.low_stock_threshold_kg` as the server used it. */
  thresholdGrams: number | null;
}

/** Null for another alert type, or one without the crop and grade that name the product. */
export function toLowStockRow(alert: AlertDto, cropNames: ReadonlyMap<string, string>): LowStockRow | null {
  const { cropId, grade, totalQtyKg, thresholdKg } = alert.params;
  if (alert.type !== 'LOW_STOCK' || typeof cropId !== 'string' || typeof grade !== 'string') return null;
  return {
    id: alert.itemKey,
    cropId,
    cropName: cropNames.get(cropId) ?? null,
    grade,
    warehouseId: alert.warehouseId,
    availableGrams: grams(totalQtyKg),
    thresholdGrams: grams(thresholdKg),
  };
}

// ---------------------------------------------------------------- Ledger

/** docs/openapi.yaml `StockTxnType`. */
export const MOVEMENT_TYPES = [
  'RECEIPT',
  'SALE',
  'TRANSFER_OUT',
  'TRANSFER_IN',
  'ADJUSTMENT',
  'WASTAGE',
  'RETURN_IN',
  'RESERVATION',
  'RELEASE',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** docs/openapi.yaml `StockLedgerEntry` (append-only, BR-37). */
export interface LedgerEntryDto {
  id: string;
  batchId: string;
  warehouseId: string;
  txnType: string;
  /** Signed: negative for outflows. */
  qtyDeltaKg: string;
  /** The batch's balance after this movement. */
  balanceAfterKg: string;
  refType?: string | null;
  refId?: string | null;
  performedAt: string;
  remarks?: string | null;
  createdByName?: string | null;
  approvedByName?: string | null;
}

export type MovementDirection = 'IN' | 'OUT' | 'NONE';

const REF_KINDS = ['GOODS_RECEIPT', 'ORDER', 'STOCK_TRANSFER', 'STOCK_ADJUSTMENT', 'RETURN_REQUEST'] as const;
export type LedgerRefKind = (typeof REF_KINDS)[number];

export interface LedgerRow {
  id: string;
  batchId: string;
  warehouseId: string;
  txnType: string;
  direction: MovementDirection;
  deltaGrams: number | null;
  balanceGrams: number | null;
  beforeGrams: number | null;
  performedAt: string;
  cropName: string | null;
  grade: string | null;
  batchCode: string | null;
  storageLocation: string | null;
  /** The API carries only a uuid, so a reference is its kind (when known) and a short id. */
  ref: { kind: LedgerRefKind | null; short: string } | null;
  /** The stock adjustment this row came from, the only reference that can be opened. */
  adjustmentId: string | null;
  remarks: string | null;
  createdByName: string | null;
  approvedByName: string | null;
}

/** The server is not consistent about the case of `refType`. */
function refKindOf(refType: string | null | undefined): LedgerRefKind | null {
  const upper = (refType ?? '').toUpperCase();
  if (upper === 'ORDER_ITEM') return 'ORDER';
  return REF_KINDS.find((k) => k === upper) ?? null;
}

/** BR-37: the sign the ledger recorded is the movement; the type only names it. */
export function toLedgerRow(dto: LedgerEntryDto, batches: ReadonlyMap<string, BatchDto>): LedgerRow {
  const deltaGrams = grams(dto.qtyDeltaKg);
  const balanceGrams = grams(dto.balanceAfterKg);
  const batch = batches.get(dto.batchId);
  const kind = refKindOf(dto.refType);
  const refId = nonBlank(dto.refId);
  return {
    id: dto.id,
    batchId: dto.batchId,
    warehouseId: dto.warehouseId,
    txnType: dto.txnType,
    direction: deltaGrams === null || deltaGrams === 0 ? 'NONE' : deltaGrams > 0 ? 'IN' : 'OUT',
    deltaGrams,
    balanceGrams,
    beforeGrams: deltaGrams === null || balanceGrams === null ? null : balanceGrams - deltaGrams,
    performedAt: dto.performedAt,
    cropName: nonBlank(batch?.cropName),
    grade: batch?.grade ?? null,
    batchCode: batch?.batchCode ?? null,
    storageLocation: nonBlank(batch?.storageLocation),
    ref: refId === null ? null : { kind, short: shortRef(refId) },
    adjustmentId: kind === 'STOCK_ADJUSTMENT' ? refId : null,
    remarks: nonBlank(dto.remarks),
    createdByName: nonBlank(dto.createdByName),
    approvedByName: nonBlank(dto.approvedByName),
  };
}

/** `movementType`, `from` and `to` go to the server; `query` and `grade` narrow the loaded rows. */
export interface LedgerFilter {
  query: string;
  grade: string;
  movementType: '' | MovementType;
  /** Inclusive `YYYY-MM-DD` Asia/Kolkata dates; empty means open. */
  from: string;
  to: string;
}

export const EMPTY_LEDGER_FILTER: Readonly<LedgerFilter> = { query: '', grade: '', movementType: '', from: '', to: '' };

export interface LedgerRequest {
  warehouseId?: string | undefined;
  batchId?: string | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

/**
 * The query of `GET /admin/stock-ledger`. The server's schema is strict and takes `from` / `to`
 * only as UTC (`Z`) instants, so an IST calendar day becomes its first and last millisecond.
 */
export function ledgerQueryParams(f: LedgerFilter, r: LedgerRequest): Record<string, string> {
  const out: Record<string, string> = {};
  if (r.warehouseId) out['warehouseId'] = r.warehouseId;
  if (r.batchId) out['batchId'] = r.batchId;
  if (f.movementType !== '') out['txnType'] = f.movementType;
  if (f.from !== '') out['from'] = new Date(`${f.from}T00:00:00.000+05:30`).toISOString();
  if (f.to !== '') out['to'] = new Date(`${f.to}T23:59:59.999+05:30`).toISOString();
  if (r.cursor) out['cursor'] = r.cursor;
  if (r.limit) out['limit'] = String(r.limit);
  return out;
}

export function filterLedgerRows(rows: readonly LedgerRow[], f: Pick<LedgerFilter, 'query' | 'grade'>): LedgerRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(
    (r) =>
      (f.grade === '' || r.grade === f.grade) &&
      (q === '' || [r.cropName, r.batchCode, r.ref?.short].some((v) => (v ?? '').toLowerCase().includes(q))),
  );
}

// ---------------------------------------------------------------- Physical count input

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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `?warehouseId=` as a lower-cased uuid; anything else is ignored rather than sent to the API. */
export function parseWarehouseParam(raw: string | null): string | null {
  return raw !== null && UUID_RE.test(raw) ? raw.toLowerCase() : null;
}

/**
 * The warehouse the page opens on. A requested warehouse is honoured when it is in the readable
 * list; before the list is known (or when it failed to load) an all-scope user's request stands,
 * since the API scopes every read anyway. An own-scope user never leaves their warehouses: an
 * unreadable id falls back to their default, and so does any request while the list is unknown.
 */
export function resolveWarehouseParam(
  requested: string | null,
  current: string,
  selection: { initialId: string; showAll: boolean },
  warehouses: readonly { id: string }[],
): string {
  if (requested === null) return current;
  if (warehouses.some((w) => w.id.toLowerCase() === requested)) return requested;
  if (selection.showAll && warehouses.length === 0) return requested;
  return selection.initialId;
}
