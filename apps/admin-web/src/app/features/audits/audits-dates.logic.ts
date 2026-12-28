/**
 * Dates as India sees them. The API sends UTC instants and the server derives the audit quarter in IST (BR-03). India
 * has one offset and no daylight saving, so a fixed shift read through the UTC fields is exact in any browser zone.
 */
import { at } from './audits.strings';

/** What a figure shows when the backend has no value for it. */
export const NO_VALUE = '—';
export const IST_OFFSET = '+05:30';
export const IST_OFFSET_MS = 330 * 60 * 1000;

const MONTHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as const;
type MonthNumber = (typeof MONTHS)[number];

export const pad2 = (n: number): string => String(n).padStart(2, '0');

function monthNumber(month: number): MonthNumber {
  return MONTHS[month - 1] ?? '1';
}

/** `month` is 1-12. */
export function monthShort(month: number): string {
  return at(`admin.audits.management.monthShort.${monthNumber(month)}`);
}

export function monthLong(month: number): string {
  return at(`admin.audits.management.month.${monthNumber(month)}`);
}

/** The instant shifted so its UTC fields are the IST wall clock; null when it is not a date. */
export function istClock(value: string | Date): Date | null {
  const ms = value instanceof Date ? value.getTime() : Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms + IST_OFFSET_MS) : null;
}

/** "YYYY-MM-DD" in IST; '' when it is not a date. */
export function istDay(value: string | Date): string {
  return istClock(value)?.toISOString().slice(0, 10) ?? '';
}

/** "9 Oct 2026" in IST; '' when it is not a date. */
export function formatDay(iso: string): string {
  const d = istClock(iso);
  return d === null ? '' : at('datetime.day', { day: d.getUTCDate(), month: monthShort(d.getUTCMonth() + 1), year: d.getUTCFullYear() });
}

/** "08:00 PM" in IST; '' when it is not a date. */
export function formatTime(iso: string): string {
  const d = istClock(iso);
  if (d === null) return '';
  const hour = d.getUTCHours();
  return at('datetime.time', {
    hour: pad2(hour % 12 === 0 ? 12 : hour % 12),
    minute: pad2(d.getUTCMinutes()),
    period: at(hour < 12 ? 'datetime.am' : 'datetime.pm'),
  });
}

/** "9 Oct 2026, 08:00 PM", or the dash. */
export function dayAndTime(iso: string | null | undefined): string {
  const day = iso ? formatDay(iso) : '';
  return day === '' ? NO_VALUE : at('datetime.dayAndTime', { day, time: formatTime(iso ?? '') });
}

/** "9 Oct 2026" from an instant or a YYYY-MM-DD, or the dash. */
export function dayOnly(iso: string | null | undefined): string {
  if (!iso) return NO_VALUE;
  return orDash(formatDay(iso.length === 10 ? `${iso}T00:00:00${IST_OFFSET}` : iso));
}

export function orDash(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value).trim();
  return text === '' ? NO_VALUE : text;
}
