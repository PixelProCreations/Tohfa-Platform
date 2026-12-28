/**
 * Asia/Kolkata calendar arithmetic of the attendance views, ported from the Super Admin mobile
 * mappers.ts (date part), utils/datetime.ts (formatAdminDate) and accessMappers.ts (correction
 * times). The API speaks IST calendar dates ("YYYY-MM-DD") and UTC instants; IST is a fixed +05:30
 * (India has no daylight saving), so shifting the instant and reading UTC fields is exact and does
 * not depend on the browser's zone. "Today" always comes from the real clock (istToday).
 * Pure: no Angular.
 */
import { at, type AttendanceStringKey } from './workforce-attendance.strings';

export { istToday } from './workforce.logic';

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function toIso(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function monthName(month: number): string {
  return at(`datetime.month.${month}` as AttendanceStringKey);
}

/** [year, month 1-12, day] of a YYYY-MM-DD, or null when it is not a real date. */
export function parseIsoDate(date: string): [number, number, number] | null {
  const m = ISO_DATE.exec(date);
  if (m === null) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return [year, month, day];
}

/** `date` moved by `days` calendar days. */
export function shiftIsoDate(date: string, days: number): string {
  const parts = parseIsoDate(date);
  if (parts === null) return date;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]) + days * DAY_MS);
  return toIso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** YYYY-MM-DD strings compare in calendar order. */
export function isAfterDate(date: string, other: string): boolean {
  return date > other;
}

/** A day after today cannot be marked or viewed (the server answers 422, BR-84f). */
export function clampToToday(date: string, today: string): string {
  return isAfterDate(date, today) ? today : date;
}

/** "25 Sep 2026" for a calendar date ('' when it is not one). */
export function formatIsoDate(date: string): string {
  const parts = parseIsoDate(date);
  if (parts === null) return '';
  return at('datetime.day', { day: parts[2], month: monthName(parts[1]), year: parts[0] });
}

export interface CalendarMonth {
  year: number;
  month: number;
  daysInMonth: number;
  /** 0 = Sunday. */
  firstWeekday: number;
  /** "Sep 2026". */
  label: string;
}

export function calendarMonthOf(date: string): CalendarMonth {
  const [year, month] = parseIsoDate(date) ?? [1970, 1, 1];
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return { year, month, daysInMonth, firstWeekday, label: at('staff.date.month', { month: monthName(month), year }) };
}

/** YYYY-MM of a date (the summary's `month` query). */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export type HistoryRange = 'Today' | '7 Days' | '30 Days' | 'This Month';
export const HISTORY_RANGES: readonly HistoryRange[] = ['Today', '7 Days', '30 Days', 'This Month'];

/** The inclusive from/to of a history range ending today. */
export function historyRangeDates(range: HistoryRange, today: string): DateSpan {
  switch (range) {
    case 'Today':
      return { from: today, to: today };
    case '7 Days':
      return { from: shiftIsoDate(today, -6), to: today };
    case '30 Days':
      return { from: shiftIsoDate(today, -29), to: today };
    case 'This Month':
    default:
      return { from: `${monthOf(today)}-01`, to: today };
  }
}

const RANGE_LABEL: Readonly<Record<HistoryRange, AttendanceStringKey>> = {
  Today: 'staff.history.range.today',
  '7 Days': 'staff.history.range.week',
  '30 Days': 'staff.history.range.month30',
  'This Month': 'staff.history.range.thisMonth',
};

export function historyRangeLabel(range: HistoryRange): string {
  return at(RANGE_LABEL[range]);
}

/** A preset ending today, or the From / To the admin picked. */
export type HistorySelection = HistoryRange | 'Custom';

export interface DateSpan {
  from: string;
  to: string;
}

export function historySelectionDates(selection: HistorySelection, custom: DateSpan, today: string): DateSpan {
  return selection === 'Custom' ? custom : historyRangeDates(selection, today);
}

/**
 * The span after picking one edge: the other edge follows so from <= to (BR-84b), and a day after
 * today is clamped to today (BR-84f). The longest span is the server's (BR-84i, a 422 shown).
 */
export function withRangeEdge(span: DateSpan, edge: 'from' | 'to', date: string, today: string): DateSpan {
  const day = clampToToday(date, today);
  if (edge === 'from') return { from: day, to: isAfterDate(day, span.to) ? day : span.to };
  return { from: isAfterDate(span.from, day) ? day : span.from, to: day };
}

// ─── Instants (mobile utils/datetime.ts formatAdminDate) ─────────────────────

interface IstParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  dayNumber: number;
}

function istParts(epochMs: number): IstParts {
  const shifted = new Date(epochMs + IST_OFFSET_MS);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    dayNumber: Math.floor((epochMs + IST_OFFSET_MS) / DAY_MS),
  };
}

/** "Today · 08:05 AM", "Yesterday · 04:20 PM" or "20 Sep 2026 · 10:30 AM" in IST; '' when not a date. */
export function formatAdminDate(iso: string, now: Date): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const p = istParts(ms);
  const daysBack = istParts(now.getTime()).dayNumber - p.dayNumber;
  const day =
    daysBack === 0
      ? at('datetime.today')
      : daysBack === 1
        ? at('datetime.yesterday')
        : at('datetime.day', { day: p.day, month: monthName(p.month), year: p.year });
  const hour12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const time = at('datetime.time', { hour: pad2(hour12), minute: pad2(p.minute), period: p.hour < 12 ? at('datetime.am') : at('datetime.pm') });
  return at('datetime.dayAndTime', { day, time });
}

// ─── Correction times (mobile accessMappers.ts) ──────────────────────────────

const HH_MM = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;
const IST_OFFSET = '+05:30';

/** An "HH:MM" on an IST calendar date as an ISO instant, or null. */
export function istTimeToIso(date: string, hhmm: string): string | null {
  const match = HH_MM.exec(hhmm.trim());
  if (match === null) return null;
  const ms = Date.parse(`${date}T${match[1]}:${match[2]}:00${IST_OFFSET}`);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/** "HH:MM" (IST) of an ISO instant, for prefilling a correction. */
export function isoToIstHhMm(iso: string | null): string {
  if (iso === null) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const ist = new Date(ms + IST_OFFSET_MS);
  return `${pad2(ist.getUTCHours())}:${pad2(ist.getUTCMinutes())}`;
}
