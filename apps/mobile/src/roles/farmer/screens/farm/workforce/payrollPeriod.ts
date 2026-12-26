import { t, type TranslationKey } from '../../../../../i18n/farmer';

/**
 * Pay-period helpers shared by Payroll and Worker detail. A period is a
 * calendar month as `YYYY-MM`, the shape `getMyWorkforcePayrollSummary` and
 * the attendance `month` filter take. Month names come from the existing
 * `farmer.weather.month.*` / `farmer.audits.monthShort.*` keys, so they follow
 * the farmer's language.
 */

const MONTH_NAME_KEYS: readonly TranslationKey[] = [
  'farmer.weather.month.jan',
  'farmer.weather.month.feb',
  'farmer.weather.month.mar',
  'farmer.weather.month.apr',
  'farmer.weather.month.may',
  'farmer.weather.month.jun',
  'farmer.weather.month.jul',
  'farmer.weather.month.aug',
  'farmer.weather.month.sep',
  'farmer.weather.month.oct',
  'farmer.weather.month.nov',
  'farmer.weather.month.dec',
];

const MONTH_SHORT_KEYS: readonly TranslationKey[] = [
  'farmer.audits.monthShort.jan',
  'farmer.audits.monthShort.feb',
  'farmer.audits.monthShort.mar',
  'farmer.audits.monthShort.apr',
  'farmer.audits.monthShort.may',
  'farmer.audits.monthShort.jun',
  'farmer.audits.monthShort.jul',
  'farmer.audits.monthShort.aug',
  'farmer.audits.monthShort.sep',
  'farmer.audits.monthShort.oct',
  'farmer.audits.monthShort.nov',
  'farmer.audits.monthShort.dec',
];

const pad = (n: number): string => String(n).padStart(2, '0');

function parsePeriod(period: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]); // 1-indexed
  return month >= 1 && month <= 12 ? { year, month } : null;
}

/** `YYYY-MM` for this calendar month (device local time). */
export function currentYearMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
}

/** `period` moved by `delta` months: ("2026-01", -1) -> "2025-12". */
export function shiftYearMonth(period: string, delta: number): string {
  const p = parsePeriod(period);
  if (!p) return period;
  const d = new Date(p.year, p.month - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** True when `period` is before this month, i.e. the farmer may step forward from it. */
export function isBeforeCurrentMonth(period: string): boolean {
  // `YYYY-MM` strings order the same way the months do.
  return period < currentYearMonth();
}

/** This month first, then the `count - 1` months before it. */
export function recentMonths(count: number): string[] {
  const now = currentYearMonth();
  return Array.from({ length: count }, (_, i) => shiftYearMonth(now, -i));
}

/** "December" / "டிசம்பர்". */
export function monthNameOf(period: string): string {
  const p = parsePeriod(period);
  const key = p ? MONTH_NAME_KEYS[p.month - 1] : undefined;
  return key ? t(key) : period;
}

/** "December 2026", in the farmer's language. */
export function periodLabel(period: string): string {
  const p = parsePeriod(period);
  if (!p) return period;
  return t('farmer.tohfaCalendar.crops.month.label', { month: monthNameOf(period), year: p.year });
}

/** `YYYY-MM` -> that month's first/last calendar day as `YYYY-MM-DD`, the
 * `periodStart`/`periodEnd` a payout is recorded against. */
export function periodBounds(period: string): { start: string; end: string } {
  const p = parsePeriod(period);
  if (!p) return { start: period, end: period };
  const lastDay = new Date(p.year, p.month, 0).getDate();
  return {
    start: `${p.year}-${pad(p.month)}-01`,
    end: `${p.year}-${pad(p.month)}-${pad(lastDay)}`,
  };
}

/** `YYYY-MM-DD` -> "15 Nov 2026" with the translated short month; anything else is shown as given. */
export function formatIsoDay(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  const key = match ? MONTH_SHORT_KEYS[Number(match[2]) - 1] : undefined;
  if (!match || !key) return iso;
  return `${match[3]} ${t(key)} ${match[1]}`;
}

/** `Date` -> `YYYY-MM-DD` in device local time (the API's date shape). */
export function toIsoDay(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
