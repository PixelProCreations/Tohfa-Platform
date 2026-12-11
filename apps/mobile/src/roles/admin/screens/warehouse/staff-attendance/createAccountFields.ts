/**
 * Pure logic behind the Create account (SA-M14) pickers, kept out of
 * CreateStaffAccountScreen so it runs in plain Node tests.
 *
 * Selects open one option sheet (a Modal list) rather than a menu drawn inside
 * the scrolling form, so a tap always lands on an option on both platforms.
 * The joining date opens the module's calendar sheet (StaffParts
 * DatePickerModal) instead of asking for typed YYYY-MM-DD; the date of birth
 * opens the same sheet with year jumps, bounded by 1900-01-01 and today
 * (BR-252).
 */
import { calendarMonthOf, dayOf, formatIsoDate, monthOf, parseIsoDate, shiftIsoDate, withDay } from './mappers';

export interface OptionRow<T extends string> {
  value: T;
  label: string;
  selected: boolean;
  disabled: boolean;
}

/** The rows of a select's option sheet, in the options' order. */
export function optionRows<T extends string>(
  options: readonly T[],
  selected: T | null | undefined,
  labelOf: (option: T) => string,
  enabled: (option: T) => boolean = () => true,
): OptionRow<T>[] {
  return options.map((value) => ({ value, label: labelOf(value), selected: value === selected, disabled: !enabled(value) }));
}

/** Where the calendar opens: the field's date, or today when it holds no valid date. */
export function pickerStartDate(value: string, today: string): string {
  return parseIsoDate(value) === null ? today : value;
}

/** The same day one month earlier (clamped to that month's length). */
export function previousMonthDate(date: string): string {
  return withDay(shiftIsoDate(withDay(date, 1), -1), dayOf(date));
}

/** The same day one month later (clamped to that month's length). */
export function nextMonthDate(date: string): string {
  return withDay(shiftIsoDate(withDay(date, calendarMonthOf(date).daysInMonth), 1), dayOf(date));
}

/** "25 Sep 2026" for the stored YYYY-MM-DD, '' when it is not a date. */
export function joiningDateText(value: string): string {
  return formatIsoDate(value);
}

/** The same day one year earlier (29 Feb becomes 28 Feb). */
export function previousYearDate(date: string): string {
  return shiftYear(date, -1);
}

/** The same day one year later (29 Feb becomes 28 Feb). */
export function nextYearDate(date: string): string {
  return shiftYear(date, 1);
}

function shiftYear(date: string, years: number): string {
  const parts = parseIsoDate(date);
  if (parts === null) return date;
  const firstOfMonth = `${String(parts[0] + years).padStart(4, '0')}-${String(parts[1]).padStart(2, '0')}-01`;
  return withDay(firstOfMonth, parts[2]);
}

/** A later month can be shown while the shown month is before the month of `max`. */
export function canGoNextMonth(date: string, max: string): boolean {
  return monthOf(date) < monthOf(max);
}

/** An earlier month can be shown while the shown month is after the month of `min`. */
export function canGoPrevMonth(date: string, min: string): boolean {
  return monthOf(date) > monthOf(min);
}

/** The last pickable day of the shown month when it is the month of `max`, else no limit. */
export function maxDayIn(date: string, max: string): number | undefined {
  return monthOf(date) === monthOf(max) ? dayOf(max) : undefined;
}

/** `date` moved inside [min, max]. */
export function clampDate(date: string, min: string, max: string): string {
  if (date < min) return min;
  if (date > max) return max;
  return date;
}
