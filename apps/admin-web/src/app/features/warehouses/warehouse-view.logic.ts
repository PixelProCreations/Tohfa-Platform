/**
 * Pure logic of the warehouse view screens: Warehouse Profile (`/warehouses/:id`), Operating
 * Information (`/operating`), Storage Information (`/storage`) and Warehouse Documents
 * (`/documents`). Framework-free so it is unit tested with `node --test`
 * (test/warehouse-view.logic.test.ts).
 *
 * Quantities arrive as decimal kg strings with 3 decimals; they are handled as integer grams
 * (see warehouses-list.logic.ts) so no figure picks up float drift.
 */
import { parseKgToGrams } from './warehouses-list.logic';

// ---------------------------------------------------------------------------------------------
// Operating hours (BR-80)
// ---------------------------------------------------------------------------------------------

export type WeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export const WEEKDAYS: readonly WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export type DayHours = { closed: true } | { closed: false; open: string; close: string };
export type OperatingWeek = Record<WeekdayKey, DayHours>;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function parseDay(value: unknown): DayHours | null {
  if (typeof value !== 'object' || value === null) return null;
  const day = value as Record<string, unknown>;
  const keys = Object.keys(day);
  if (day['closed'] === true) return keys.length === 1 ? { closed: true } : null;
  if (day['closed'] !== false || keys.length !== 3) return null;
  const open = day['open'];
  const close = day['close'];
  if (typeof open !== 'string' || typeof close !== 'string') return null;
  if (!HHMM.test(open) || !HHMM.test(close) || open >= close) return null;
  return { closed: false, open, close };
}

/**
 * `Warehouse.operatingHours` is "the stored JSON passed through unchanged", so a row written
 * before BR-80 fixed the shape may hold anything. Only the one accepted shape (all seven
 * weekdays, each closed or open-before-close `HH:MM`) is read; anything else is null and the
 * screen says the hours are not set rather than guessing.
 */
export function parseOperatingHours(value: unknown): OperatingWeek | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).length !== WEEKDAYS.length) return null;
  const week: Partial<OperatingWeek> = {};
  for (const key of WEEKDAYS) {
    const day = parseDay(raw[key]);
    if (day === null) return null;
    week[key] = day;
  }
  return week as OperatingWeek;
}

const KOLKATA_WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' });

/** Today's weekday in Asia/Kolkata, the zone every warehouse runs in (as the API's days). */
export function weekdayInKolkata(now: Date): WeekdayKey {
  return KOLKATA_WEEKDAY.format(now).slice(0, 3).toLowerCase() as WeekdayKey;
}

/** `18:00` → `06:00 PM`. The AM / PM labels come from the string catalogue. */
export function formatClock(hhmm: string, labels: { am: string; pm: string }): string {
  const [h, m] = hhmm.split(':');
  const hour = Number(h);
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(twelve).padStart(2, '0')}:${m} ${hour < 12 ? labels.am : labels.pm}`;
}

// ---------------------------------------------------------------------------------------------
// Storage locations (BR-79 / BR-125)
// ---------------------------------------------------------------------------------------------

/** The `StorageLocation` fields these screens read (docs/openapi.yaml). */
export interface StorageLocationLike {
  id: string;
  code: string;
  name: string;
  locationType: string | null;
  capacityKg: string | null;
  isActive: boolean;
  usedKg: string;
  batchCount: number;
  subtreeUsedKg: string;
  subtreeBatchCount: number;
  level: number;
  parentId: string | null;
}

export interface StorageRow {
  [key: string]: unknown;
  id: string;
  code: string;
  name: string;
  locationType: string | null;
  isActive: boolean;
  level: number;
  /** Display-only capacity of the location; null when none is set. */
  capacityGrams: number | null;
  /** On-hand stock linked to the location and everything under it (BR-125). */
  usedGrams: number;
  /** capacity − used; negative when over the display capacity, never clamped. */
  availableGrams: number | null;
  utilization: number | null;
  occupied: boolean;
}

export type StorageStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export interface StorageSummary {
  total: number;
  active: number;
  /** Locations holding at least one active batch, themselves or below them. */
  occupied: number;
  /** Active locations with nothing placed in them. */
  available: number;
}

/**
 * used / capacity × 100 to one decimal, from integer grams. Null without a positive capacity.
 * Above 100 when over capacity; only the drawn bar is clamped (see `barWidth`).
 */
export function utilizationPercent(usedGrams: number, capacityGrams: number | null): number | null {
  if (capacityGrams === null || capacityGrams <= 0) return null;
  return Math.round((usedGrams * 1000) / capacityGrams) / 10;
}

const PERCENT_ONE = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** `74.2`, `61.0`: the one-decimal percentage the storage screens print. */
export function formatPercentOne(value: number): string {
  return PERCENT_ONE.format(value);
}

/**
 * Occupancy is the location's sub-tree figure (BR-125): a parent such as "Cold Storage A" holds
 * whatever its racks hold, and its display capacity is compared against that.
 */
export function toStorageRows(locations: readonly StorageLocationLike[]): StorageRow[] {
  return locations.map((l) => {
    const capacityGrams = parseKgToGrams(l.capacityKg);
    const usedGrams = parseKgToGrams(l.subtreeUsedKg) ?? 0;
    return {
      id: l.id,
      code: l.code,
      name: l.name,
      locationType: l.locationType,
      isActive: l.isActive,
      level: l.level,
      capacityGrams,
      usedGrams,
      availableGrams: capacityGrams === null ? null : capacityGrams - usedGrams,
      utilization: utilizationPercent(usedGrams, capacityGrams),
      occupied: l.subtreeBatchCount > 0,
    };
  });
}

export function storageSummary(rows: readonly StorageRow[]): StorageSummary {
  return {
    total: rows.length,
    active: rows.filter((r) => r.isActive).length,
    occupied: rows.filter((r) => r.occupied).length,
    available: rows.filter((r) => r.isActive && !r.occupied).length,
  };
}

/** Status pill and free text (name, code or type). Convenience only; scoping is server-side. */
export function filterStorageRows(
  rows: readonly StorageRow[],
  f: { status: StorageStatusFilter; query: string },
): StorageRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.status === 'ACTIVE' && !r.isActive) return false;
    if (f.status === 'INACTIVE' && r.isActive) return false;
    if (!q) return true;
    return [r.name, r.code, r.locationType ?? ''].some((s) => s.toLowerCase().includes(q));
  });
}

// ---------------------------------------------------------------------------------------------
// Documents (BR-105)
// ---------------------------------------------------------------------------------------------

export type DocumentStatus = 'ACTIVE' | 'EXPIRING_SOON' | 'EXPIRED' | 'ARCHIVED';
export type BadgeTone = 'success' | 'warning' | 'danger' | 'neutral';

/** The status is derived by the API at read time (BR-105); the client only colours it. */
export function documentStatusTone(status: DocumentStatus): BadgeTone {
  switch (status) {
    case 'ACTIVE':
      return 'success';
    case 'EXPIRING_SOON':
      return 'warning';
    case 'EXPIRED':
      return 'danger';
    default:
      return 'neutral';
  }
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_FORMAT = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const KOLKATA_DAY_FORMAT = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

/** A `YYYY-MM-DD` calendar day as `12 Oct 2026`, read in UTC so the day never shifts. */
export function formatDateOnly(value: string | null): string | null {
  if (value === null) return null;
  const m = DATE_ONLY.exec(value);
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(date.getTime()) ? null : DAY_FORMAT.format(date);
}

const DAY_MONTH_FORMAT = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });

/** A `YYYY-MM-DD` calendar day as `25 Dec` (special operating days). */
export function formatDayMonth(value: string): string | null {
  const m = DATE_ONLY.exec(value);
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return Number.isNaN(date.getTime()) ? null : DAY_MONTH_FORMAT.format(date);
}

/** A timestamp as its Asia/Kolkata calendar day. */
export function formatTimestampDay(value: string | null): string | null {
  if (value === null) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : KOLKATA_DAY_FORMAT.format(date);
}

// ---------------------------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------------------------

/** Address, city and pincode as one line; null when none of them is set. */
export function formatAddress(
  address: string | null | undefined,
  city: string | null | undefined,
  pincode: string | null | undefined,
): string | null {
  const parts = [address, city, pincode].map((p) => p?.trim() ?? '').filter((p) => p !== '');
  return parts.length === 0 ? null : parts.join(', ');
}

const MAP_BASE = 'https://www.openstreetmap.org/';

/** An external map link for the stored coordinates; null without both of them. */
export function mapLink(latitude: number | null | undefined, longitude: number | null | undefined): string | null {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  return `${MAP_BASE}?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
}

export interface AssignmentLike {
  adminCode: string | null;
  fullName: string;
  status: 'PENDING' | 'ACTIVE' | 'DISABLED';
}

/** The ACTIVE assignment when there is one, else the first live one listed (BR-81). */
export function pickAssignedAdmin<T extends AssignmentLike>(items: readonly T[]): T | null {
  return items.find((a) => a.status === 'ACTIVE') ?? items[0] ?? null;
}
