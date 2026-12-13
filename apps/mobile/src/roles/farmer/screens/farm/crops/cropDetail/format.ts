import { t } from '../../../../../../i18n/farmer';
import type { FarmCropResponse } from '../../../../api/crops';
import type { DiaryEntrySummary } from '../../../../api/farmDiary';

// Real-data helpers (dates, diary summaries). Moved out of CropDetailScreen.tsx.

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MS_PER_DAY = 86_400_000;
const MINUTES_PER_HOUR = 60;

/** Whole-day difference, `b - a`, ignoring time-of-day. */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

/** `"YYYY-MM-DD"` -> `"15 Jul 2026"`; `null` -> a translated placeholder. */
export function formatIsoDisplay(iso: string | null): string {
  if (!iso) return t('farmer.crops.detail.notSet');
  const parts = iso.split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (!year || !month || !day) return iso;
  return `${day} ${MONTHS_SHORT[month - 1] ?? ''} ${year}`;
}

/** `"YYYY-MM-DD"` -> local-midnight Date, or null when missing or malformed. */
function parseDateOnly(ymd: string | null | undefined): Date | null {
  if (!ymd) return null;
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

/**
 * The local day a diary entry's work was DONE: its `activityOn` (a date-only
 * "YYYY-MM-DD", no time part). `loggedAt` is only when the row was saved — a
 * back-dated or seeded entry is saved long after the work — so it is used
 * only when `activityOn` is missing. null if neither parses.
 */
export function diaryActivityDay(entry: Pick<DiaryEntrySummary, 'activityOn' | 'loggedAt'>): Date | null {
  const day = parseDateOnly(entry.activityOn);
  if (day) return day;
  const saved = new Date(entry.loggedAt);
  if (Number.isNaN(saved.getTime())) return null;
  return new Date(saved.getFullYear(), saved.getMonth(), saved.getDate());
}

/** Newest activity first; same-day entries by save time, newest first (the server's order). */
export function compareDiaryNewestFirst(a: DiaryEntrySummary, b: DiaryEntrySummary): number {
  const dayA = diaryActivityDay(a)?.getTime() ?? 0;
  const dayB = diaryActivityDay(b)?.getTime() ?? 0;
  if (dayA !== dayB) return dayB - dayA;
  return b.loggedAt.localeCompare(a.loggedAt);
}

/** A diary entry's activity day as `"15 Jul"` (date only: `activityOn` has no time). */
export function formatDiaryDay(entry: Pick<DiaryEntrySummary, 'activityOn' | 'loggedAt'>): string {
  const day = diaryActivityDay(entry);
  if (!day) return '';
  return `${day.getDate()} ${MONTHS_SHORT[day.getMonth()] ?? ''}`;
}

/** Whole local days from the entry's activity day to today, never negative. */
export function daysSinceDiaryActivity(entry: Pick<DiaryEntrySummary, 'activityOn' | 'loggedAt'>): number {
  const day = diaryActivityDay(entry);
  if (!day) return 0;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, daysBetween(day, today));
}

/** `95` -> `"1h 35m"`, `50` -> `"50m"`. */
export function formatMinutesDuration(minutes: number): string {
  const h = Math.floor(minutes / MINUTES_PER_HOUR);
  const m = minutes % MINUTES_PER_HOUR;
  if (h <= 0) return `${m}m`;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/** `GRADE_A` -> `"Grade A"`; anything unrecognised is returned as-is. */
export function formatGradeLabel(grade: string): string {
  switch (grade) {
    case 'GRADE_A':
      return t('farmer.cropDetail.grade', { grade: 'A' });
    case 'GRADE_B':
      return t('farmer.cropDetail.grade', { grade: 'B' });
    case 'GRADE_C':
      return t('farmer.cropDetail.grade', { grade: 'C' });
    default:
      return grade;
  }
}

/**
 * t()'s key parameter is a literal string union, so a template-built key
 * (`` `farmer.crops.status.${status.toLowerCase()}` ``) doesn't type-check —
 * this maps the four real enum values to the literal keys added alongside it
 * in farmer.en.json/farmer.ta.json.
 */
export function cropStatusLabelKey(
  status: FarmCropResponse['status'],
): 'farmer.crops.status.planned' | 'farmer.crops.status.growing' | 'farmer.crops.status.harvested' | 'farmer.crops.status.failed' {
  switch (status) {
    case 'PLANNED':
      return 'farmer.crops.status.planned';
    case 'GROWING':
      return 'farmer.crops.status.growing';
    case 'HARVESTED':
      return 'farmer.crops.status.harvested';
    case 'FAILED':
      return 'farmer.crops.status.failed';
  }
}
