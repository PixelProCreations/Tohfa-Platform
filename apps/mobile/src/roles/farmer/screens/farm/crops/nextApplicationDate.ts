import { t } from '../../../../../i18n/farmer';
import { daysUntil } from './inputApplications';

/**
 * Pure helpers for the optional "Next application date" a farmer can pick on a fertigation
 * (Log Fertigation, Add / Edit Input). Dates are YYYY-MM-DD strings compared as strings, so
 * no timezone or float is involved; "today" is always the India day the caller passes in.
 */

/** True when `next` is earlier than the day the input was applied (the server answers 422). */
export function isBeforeApplied(next: string, appliedOn: string): boolean {
  return next < appliedOn;
}

/**
 * The small badge beside a picked date: "today", "in 1 day", "in N days" counted from today in
 * India. Null for a past date, which is not a reminder and is blocked before saving anyway.
 */
export function nextDateBadge(next: string, today: string): string | null {
  const days = daysUntil(next, today);
  if (days < 0) return null;
  if (days === 0) return t('farmer.nextApplicationDate.today');
  if (days === 1) return t('farmer.nextApplicationDate.inOneDay');
  return t('farmer.nextApplicationDate.inDays', { count: days });
}

/** `YYYY-MM-DD` -> a local `Date` at midnight (what the calendar overlay works in). */
export function isoToLocalDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}
