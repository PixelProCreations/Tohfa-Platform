/**
 * BR-292 (owner request 2026-12-10, "we need calendar view"): the pure logic of
 * the TOHFA Calendar month grid. Pure TypeScript: no React, no API calls, no t().
 *
 * The grid has no month state of its own: it draws whatever month the BR-290
 * picker holds. Its markers come only from data the calendar already loads
 * (BR-290 own harvests, BR-291 platform events), so it adds no request.
 *
 * Dates are `YYYY-MM-DD` calendar dates and all arithmetic is UTC on those
 * strings (as addDaysIso / monthBounds do), so the device time zone can never
 * move a harvest or an event to the neighbouring day.
 */
import {
  addDaysIso,
  isInYearMonth,
  monthBounds,
  type OwnHarvestRow,
  type PlatformEventRow,
  type YearMonth,
} from './tohfaCalendarLogic';

/**
 * 0 = Sunday. The farmer app's existing calendars (the farm diary calendar, the
 * shared @tohfa/mobile-ui DatePicker, New Crop's date modal) all start the week
 * on Sunday, so this one does too. buildMonthGrid takes another start day if the
 * owner ever decides on Monday-first.
 */
export const CALENDAR_WEEK_STARTS_ON = 0;

/** Always six weeks, so the grid keeps one height while the farmer flips months. */
const GRID_WEEKS = 6;
const DAYS_PER_WEEK = 7;

/** Days in the month (28-31); Date.UTC's day 0 of the next month is this month's last day. */
export function daysInMonth(ym: YearMonth): number {
  return new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
}

/** 0 = Sunday ... 6 = Saturday, for a `YYYY-MM-DD` calendar date. */
export function weekdayOfIso(iso: string): number {
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).getUTCDay();
}

export interface MonthGridCell {
  /** YYYY-MM-DD. */
  iso: string;
  /** Day of its own month (1-31). */
  day: number;
  /** 0 = Sunday ... 6 = Saturday. */
  weekday: number;
  /** False for the leading / trailing days of the neighbouring months. */
  inMonth: boolean;
}

/**
 * The 6 x 7 grid of the month: rows of seven consecutive days starting on
 * `weekStartsOn`, with the neighbouring months' days before the 1st and after
 * the last day, wrapping the year.
 */
export function buildMonthGrid(ym: YearMonth, weekStartsOn: number = CALENDAR_WEEK_STARTS_ON): MonthGridCell[][] {
  const first = monthBounds(ym).from;
  const leading = (weekdayOfIso(first) - weekStartsOn + DAYS_PER_WEEK) % DAYS_PER_WEEK;
  const start = addDaysIso(first, -leading);
  const rows: MonthGridCell[][] = [];
  for (let week = 0; week < GRID_WEEKS; week += 1) {
    const row: MonthGridCell[] = [];
    for (let d = 0; d < DAYS_PER_WEEK; d += 1) {
      const iso = addDaysIso(start, week * DAYS_PER_WEEK + d);
      row.push({ iso, day: Number(iso.slice(8, 10)), weekday: weekdayOfIso(iso), inMonth: isInYearMonth(iso, ym) });
    }
    rows.push(row);
  }
  return rows;
}

/** What one day of the grid carries. No sowing: sowing is month-level (BR-290). */
export interface DayItems {
  harvests: OwnHarvestRow[];
  events: PlatformEventRow[];
  /** harvests + events, for the marker and the cell's accessibility label. */
  count: number;
}

export interface ItemsByDayInput {
  ym: YearMonth;
  /** The month's own harvests (buildMonthView's yourHarvests, already date-ordered). */
  harvests: readonly OwnHarvestRow[];
  /** The month's platform events (platformEventsOf, already date-then-time ordered). */
  events: readonly PlatformEventRow[];
}

/**
 * The month's harvests and events keyed by their date. Only days inside the
 * chosen month are kept: the neighbouring months' cells never carry markers,
 * because their data is not loaded. The input order is kept within a day.
 */
export function itemsByDay({ ym, harvests, events }: ItemsByDayInput): Map<string, DayItems> {
  const map = new Map<string, DayItems>();
  const entry = (iso: string): DayItems => {
    let day = map.get(iso);
    if (day === undefined) {
      day = { harvests: [], events: [], count: 0 };
      map.set(iso, day);
    }
    return day;
  };
  for (const h of harvests) {
    // An undated planting (BR-294 item 8) belongs to no day.
    if (h.date === null || !isInYearMonth(h.date, ym)) continue;
    const day = entry(h.date.slice(0, 10));
    day.harvests.push(h);
    day.count += 1;
  }
  for (const e of events) {
    if (!isInYearMonth(e.date, ym)) continue;
    const day = entry(e.date.slice(0, 10));
    day.events.push(e);
    day.count += 1;
  }
  return map;
}

/** One day's items; a day with nothing is an empty entry, never undefined. */
export function dayItemsOf(map: ReadonlyMap<string, DayItems>, iso: string): DayItems {
  return map.get(iso) ?? { harvests: [], events: [], count: 0 };
}
