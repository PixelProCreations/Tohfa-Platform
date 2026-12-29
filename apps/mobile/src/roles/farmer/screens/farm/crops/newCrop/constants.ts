import type { ExpectedGrade, SeedQuantityUnit } from '../../../../api/crops';

/** Backend enum values accepted by CreateFarmCropBody.seedQuantityUnit. */
export const SEED_QUANTITY_UNITS: SeedQuantityUnit[] = ['grams', 'kg', 'packets', 'units'];

// BR-301: there is deliberately no fixed "days to maturity" default here. The
// expected-harvest suggestion comes from each crop's own crop-master
// `durationDays` (see harvestSuggestion.ts), or is left empty.

export const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type UiGrade = 'Grade A' | 'Grade B' | 'Grade C';
export const UI_GRADES: readonly UiGrade[] = ['Grade A', 'Grade B', 'Grade C'];

export const GRADE_TO_API: Record<UiGrade, ExpectedGrade> = {
  'Grade A': 'GRADE_A',
  'Grade B': 'GRADE_B',
  'Grade C': 'GRADE_C',
};

export const GRADE_FROM_API: Record<ExpectedGrade, UiGrade> = {
  GRADE_A: 'Grade A',
  GRADE_B: 'Grade B',
  GRADE_C: 'Grade C',
};

/**
 * A server calendar day ("2026-11-01", or a timestamp starting with one) as this
 * screen's display string, or '' when there is none. Read as a LOCAL date from
 * its digits, so a timezone never moves it to the day before.
 */
export function isoToDisplayDate(iso: string | null): string {
  const match = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  if (!match) return '';
  return formatDisplayDate(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

/** Fallback display date when a stored display string cannot be parsed. */
const FALLBACK_YEAR = 2026;
const FALLBACK_MONTH_INDEX = 5;
const FALLBACK_DAY = 2;

/**
 * Short month names are the DISPLAY-DATE FORMAT ("2 Jun 2026") that
 * parseDisplayDate round-trips; they are a data format, not UI copy.
 */
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function parseDisplayDate(dateStr: string): Date {
  const parts = dateStr.trim().split(' ');
  if (parts.length === 3) {
    const day = parseInt(parts[0] ?? '1', 10);
    const monthIndex = MONTHS_SHORT.findIndex((m) => m.toLowerCase() === parts[1]?.toLowerCase());
    const year = parseInt(parts[2] ?? String(FALLBACK_YEAR), 10);
    if (!isNaN(day) && monthIndex !== -1 && !isNaN(year)) {
      return new Date(year, monthIndex, day);
    }
  }
  return new Date(FALLBACK_YEAR, FALLBACK_MONTH_INDEX, FALLBACK_DAY);
}

export function formatDisplayDate(date: Date): string {
  const day = date.getDate();
  const month = MONTHS_SHORT[date.getMonth()];
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

/** `YYYY-MM-DD` for the API from this screen's `"2 Jun 2026"` display strings. */
export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * BR-301: the expected harvest date for the request, or undefined when the
 * farmer left it empty (optional in createFarmCropBody / FarmCropCreateRequest).
 */
export function optionalIsoDate(display: string): string | undefined {
  return display.trim() ? toIsoDate(parseDisplayDate(display)) : undefined;
}

/** Picker option list cap, as a share of the window height (leaves backdrop above and below the panel). */
export const PICKER_LIST_MAX_HEIGHT_RATIO = 0.6;
