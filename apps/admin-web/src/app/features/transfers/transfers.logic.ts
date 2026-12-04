/**
 * Pure logic behind the Inter-Warehouse Transfer screens (designs 22–24). No Angular imports, so it
 * is unit-tested directly (apps/admin-web/test/transfers.logic.test.ts).
 *
 * Quantities are `Quantity` decimal strings (kg, up to 3 decimals) compared as integer grams, never
 * floats — the same helpers the inventory dashboard uses.
 *
 * Status vocabulary. The designs draw Created / In Transit / Arrived / Received; the API's
 * `WarehouseTransfer.status` (docs/openapi.yaml, BR-102) is PENDING_APPROVAL / IN_TRANSIT / RECEIVED /
 * CANCELLED. CREATED stands for PENDING_APPROVAL; ARRIVED (physically at the destination, not yet
 * received into stock) has no API equivalent — a spec gap noted in transfers.service.ts.
 */
import { parseKgToGrams } from '../inventory/inventory-dashboard.logic';

export type TransferStatus = 'CREATED' | 'IN_TRANSIT' | 'ARRIVED' | 'RECEIVED' | 'CANCELLED';

/** The status pills of the list, in the design's order ("All" is the empty filter). */
export const FILTER_STATUSES: readonly TransferStatus[] = ['CREATED', 'IN_TRANSIT', 'ARRIVED', 'RECEIVED'];

/** Badge class per status (22.png: In Transit blue, Arrived green, Received purple, Created amber). */
export const STATUS_BADGE: Readonly<Record<TransferStatus, string>> = {
  CREATED: 'tohfa-badge-warning',
  IN_TRANSIT: 'tohfa-badge-info',
  ARRIVED: 'tohfa-badge-success',
  RECEIVED: 'tohfa-badge-purple',
  CANCELLED: 'tohfa-badge-neutral',
};

/** Material Symbols icon drawn inside each status badge. */
export const STATUS_ICON: Readonly<Record<TransferStatus, string>> = {
  CREATED: 'description',
  IN_TRANSIT: 'local_shipping',
  ARRIVED: 'check_circle',
  RECEIVED: 'inventory_2',
  CANCELLED: 'cancel',
};

/** One row of the transfer list (a type alias, so it is a data-table `Row`). */
export type TransferRow = {
  id: string;
  transferNumber: string;
  fromWarehouseId: string;
  fromWarehouseName: string;
  toWarehouseId: string;
  toWarehouseName: string;
  /** Comma-separated product names. */
  items: string;
  /** Total quantity, a `Quantity` kg string. */
  qtyKg: string;
  /** IST wall-clock timestamp with offset, e.g. `2026-10-12T10:24:00+05:30`. */
  createdAt: string;
  /** `YYYY-MM-DD`. */
  expectedArrival: string;
  status: TransferStatus;
};

export type TransferFilter = {
  query: string;
  /** '' for all statuses. */
  status: TransferStatus | '';
  /** '' for any warehouse. */
  fromWarehouseId: string;
  toWarehouseId: string;
  /** Inclusive `YYYY-MM-DD` bounds on the created date; '' for open-ended. */
  dateFrom: string;
  dateTo: string;
};

export const EMPTY_FILTER: TransferFilter = {
  query: '',
  status: '',
  fromWarehouseId: '',
  toWarehouseId: '',
  dateFrom: '',
  dateTo: '',
};

/** The calendar date (`YYYY-MM-DD`) of a timestamp, as recorded (no timezone conversion). */
function datePart(timestamp: string): string {
  return timestamp.slice(0, 10);
}

/** Convenience filtering only: what a role may see is decided by the API (BR-30, BR-102 §7). */
export function filterTransfers(rows: readonly TransferRow[], f: TransferFilter): TransferRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    const day = datePart(r.createdAt);
    return (
      (f.status === '' || r.status === f.status) &&
      (f.fromWarehouseId === '' || r.fromWarehouseId === f.fromWarehouseId) &&
      (f.toWarehouseId === '' || r.toWarehouseId === f.toWarehouseId) &&
      (f.dateFrom === '' || day >= f.dateFrom) &&
      (f.dateTo === '' || day <= f.dateTo) &&
      (q === '' ||
        r.transferNumber.toLowerCase().includes(q) ||
        r.fromWarehouseName.toLowerCase().includes(q) ||
        r.toWarehouseName.toLowerCase().includes(q) ||
        r.items.toLowerCase().includes(q))
    );
  });
}

export type TransferCounts = { total: number; created: number; inTransit: number; arrived: number };

/** The KPI tiles. A received transfer has also arrived, so Arrived counts both. */
export function countTransfers(rows: readonly TransferRow[]): TransferCounts {
  const counts: TransferCounts = { total: rows.length, created: 0, inTransit: 0, arrived: 0 };
  for (const r of rows) {
    if (r.status === 'CREATED') counts.created += 1;
    else if (r.status === 'IN_TRANSIT') counts.inTransit += 1;
    else if (r.status === 'ARRIVED' || r.status === 'RECEIVED') counts.arrived += 1;
  }
  return counts;
}

const NUMBER = /^TRF-(\d+)$/;

/** The next `TRF-#####` number after the highest existing one. The API assigns it in reality. */
export function nextTransferNumber(numbers: readonly string[]): string {
  let max = 0;
  for (const n of numbers) {
    const m = NUMBER.exec(n);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `TRF-${String(max + 1).padStart(5, '0')}`;
}

export type TransferDraft = {
  sourceId: string;
  destinationId: string;
  productId: string;
  /** What the user typed, in kg. */
  quantity: string;
  reason: string;
};

export type DraftError =
  | 'SOURCE_REQUIRED'
  | 'DESTINATION_REQUIRED'
  | 'SAME_WAREHOUSE'
  | 'PRODUCT_REQUIRED'
  | 'QUANTITY_REQUIRED'
  | 'QUANTITY_INVALID'
  | 'QUANTITY_NOT_POSITIVE'
  | 'QUANTITY_EXCEEDS_AVAILABLE'
  | 'AVAILABILITY_UNKNOWN'
  | 'REASON_REQUIRED';

/**
 * The client mirror of BR-102 §1: distinct warehouses, a positive `Quantity` of at most three
 * decimals, no more than the stock available at the source (integer grams). The API repeats every
 * check under a row lock; this only keeps the button honest.
 */
export function validateDraft(d: TransferDraft, availableGrams: number | null): DraftError[] {
  const errors: DraftError[] = [];
  if (d.sourceId === '') errors.push('SOURCE_REQUIRED');
  if (d.destinationId === '') errors.push('DESTINATION_REQUIRED');
  if (d.sourceId !== '' && d.sourceId === d.destinationId) errors.push('SAME_WAREHOUSE');
  if (d.productId === '') errors.push('PRODUCT_REQUIRED');

  const typed = d.quantity.trim();
  if (typed === '') {
    errors.push('QUANTITY_REQUIRED');
  } else {
    const grams = parseKgToGrams(typed);
    if (grams === null) errors.push('QUANTITY_INVALID');
    else if (grams <= 0) errors.push('QUANTITY_NOT_POSITIVE');
    else if (d.productId !== '' && d.sourceId !== '') {
      if (availableGrams === null) errors.push('AVAILABILITY_UNKNOWN');
      else if (grams > availableGrams) errors.push('QUANTITY_EXCEEDS_AVAILABLE');
    }
  }

  if (d.reason === '') errors.push('REASON_REQUIRED');
  return errors;
}

export function canSubmit(d: TransferDraft, availableGrams: number | null, confirmed: boolean): boolean {
  return confirmed && validateDraft(d, availableGrams).length === 0;
}

// ---------- Formatting ----------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STAMP = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/;

function parts(value: string): { y: string; m: number; d: string; hh: number; mm: string } | null {
  const p = STAMP.exec(value);
  if (!p) return null;
  return { y: p[1] ?? '', m: Number(p[2]) - 1, d: p[3] ?? '', hh: Number(p[4] ?? '0'), mm: p[5] ?? '00' };
}

/** `2026-10-14` → `14 Oct 2026`. */
export function formatDate(value: string): string {
  const p = parts(value);
  return p ? `${p.d} ${MONTHS[p.m] ?? ''} ${p.y}` : value;
}

/** Wall-clock time as recorded: `…T16:15…` → `11 Oct 2026, 04:15 PM`. */
export function formatDateTime12(value: string): string {
  const p = parts(value);
  if (!p) return value;
  const suffix = p.hh < 12 ? 'AM' : 'PM';
  const h12 = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${formatDate(value)}, ${String(h12).padStart(2, '0')}:${p.mm} ${suffix}`;
}

/** `…T09:10…` → `12 Oct 2026, 09:10` (the timeline's style). */
export function formatDateTime24(value: string): string {
  const p = parts(value);
  return p ? `${formatDate(value)}, ${String(p.hh).padStart(2, '0')}:${p.mm}` : value;
}

/** The date-range chip: `Oct 1 – Oct 31, 2026`; the year once when both ends share it. */
export function formatDateRange(from: string, to: string): string {
  const a = parts(from);
  const b = parts(to);
  if (!a || !b) return '';
  const short = (p: NonNullable<typeof a>): string => `${MONTHS[p.m] ?? ''} ${Number(p.d)}`;
  return a.y === b.y ? `${short(a)} – ${short(b)}, ${b.y}` : `${short(a)}, ${a.y} – ${short(b)}, ${b.y}`;
}

/** IST is a fixed +05:30 (no daylight saving), so the offset is exact. */
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** An instant as IST wall-clock time with its offset, the shape the mock rows use. */
export function istTimestamp(at: Date): string {
  return `${new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 19)}+05:30`;
}

/** `YYYY-MM-DD` plus whole calendar days. */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// ---------- Detail ----------

export type TimelineKind = 'CREATED' | 'SUBMITTED' | 'DISPATCHED' | 'IN_TRANSIT' | 'ARRIVED' | 'RECEIVED' | 'CANCELLED';

export type TimelineEvent = {
  kind: TimelineKind;
  /** IST wall-clock timestamp with offset. */
  at: string;
  actorName: string;
  /** The quantity the event moved (dispatched / received), a `Quantity` kg string. */
  qtyKg?: string;
  /** Drawn as a filled circle (dispatch onwards in design 24); creation steps are hollow. */
  emphasis: boolean;
};

/** One transfer as the detail screen (design 24) reads it. */
export type TransferDetail = {
  id: string;
  transferNumber: string;
  status: TransferStatus;
  fromLabel: string;
  toLabel: string;
  productName: string;
  grade: string;
  batchCode: string;
  requestedKg: string;
  dispatchedKg: string;
  /** Null until dispatched. */
  dispatchReference: string | null;
  transport: string | null;
  receivedKg: string;
  damagedKg: string;
  missingKg: string;
  excessKg: string;
  reason: string | null;
  /** Newest first. */
  timeline: TimelineEvent[];
};

// ---------- Received-quantity balance ----------

export type BalanceInput = {
  status: TransferStatus;
  dispatchedGrams: number;
  receivedGrams: number;
  damagedGrams: number;
  missingGrams: number;
  excessGrams: number;
};

export type Mismatch = { kind: 'STILL_EXPECTED' | 'SHORT' | 'EXCESS' | 'NONE'; grams: number };

/**
 * The Transfer Details "Still expected" and "Mismatch" rows. Until the transfer is received, what has
 * not been counted (received, damaged or missing) is still expected; once received, damaged and
 * missing are the shortfall (BR-126: they are part of it, never stocked) and excess is an over-delivery.
 */
export function transferBalance(b: BalanceInput): { stillExpectedGrams: number; mismatch: Mismatch } {
  const open = b.status === 'CREATED' || b.status === 'IN_TRANSIT';
  const stillExpectedGrams = open
    ? Math.max(0, b.dispatchedGrams - b.receivedGrams - b.damagedGrams - b.missingGrams)
    : 0;
  if (stillExpectedGrams > 0) return { stillExpectedGrams, mismatch: { kind: 'STILL_EXPECTED', grams: stillExpectedGrams } };
  const short = b.damagedGrams + b.missingGrams;
  if (short > 0) return { stillExpectedGrams, mismatch: { kind: 'SHORT', grams: short } };
  if (b.excessGrams > 0) return { stillExpectedGrams, mismatch: { kind: 'EXCESS', grams: b.excessGrams } };
  return { stillExpectedGrams, mismatch: { kind: 'NONE', grams: 0 } };
}
