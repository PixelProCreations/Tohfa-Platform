/**
 * BR-290: turns the pure calendar values of tohfaCalendarLogic.ts into the
 * strings the TOHFA Calendar screens show. Month names come from the existing
 * catalogue keys (`farmer.weather.month.*` full, `farmer.audits.monthShort.*`
 * short), never from toLocaleDateString: Hermes' Tamil locale data is not
 * guaranteed. Day + month dates reuse the farmer's existing formatter.
 */
import { t, type TranslationKey } from '../../../../i18n/farmer';
import type { FarmCropStatus } from '../../api/crops';
import { formatDayMonth, formatDayMonthYear } from '../farm/livestock/animalRecordView';
import { monthRuns, type CropSeason, type OwnHarvestDate, type PlatformEventType, type YearMonth } from './tohfaCalendarLogic';

export { formatDayMonth, formatDayMonthYear };

const MONTH_FULL_KEYS: readonly TranslationKey[] = [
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

/** 12 -> "December" / "டிசம்பர்". */
export function monthName(month: number): string {
  const key = MONTH_FULL_KEYS[month - 1];
  return key === undefined ? String(month) : t(key);
}

/** 12 -> "Dec" / "டிச". */
export function monthShort(month: number): string {
  const key = MONTH_SHORT_KEYS[month - 1];
  return key === undefined ? String(month) : t(key);
}

/** {2026, 12} -> "December 2026". */
export function yearMonthLabel(ym: YearMonth): string {
  return t('farmer.tohfaCalendar.crops.month.label', { month: monthName(ym.month), year: ym.year });
}

/** [3,4,5,6,9,10] -> "Mar – Jun, Sep – Oct"; a single month stays one name. */
export function monthRunsLabel(months: readonly number[]): string {
  return monthRuns(months)
    .map((run) =>
      run.from === run.to
        ? monthShort(run.from)
        : t('farmer.tohfaCalendar.crops.monthRange', { from: monthShort(run.from), to: monthShort(run.to) }),
    )
    .join(t('farmer.tohfaCalendar.crops.listSeparator'));
}

/** D14, long form: "70 days to harvest", "90–120 days to harvest", "210 days per crop cycle", or "not set". */
export function durationText(season: CropSeason): string {
  const d = season.duration;
  if (d === null) return t('farmer.tohfaCalendar.crops.days.notSet');
  if (season.perennial) {
    return d.minDays === d.maxDays
      ? t('farmer.tohfaCalendar.crops.days.cycle', { days: d.minDays })
      : t('farmer.tohfaCalendar.crops.days.cycleRange', { min: d.minDays, max: d.maxDays });
  }
  return d.minDays === d.maxDays
    ? t('farmer.tohfaCalendar.crops.days.single', { days: d.minDays })
    : t('farmer.tohfaCalendar.crops.days.range', { min: d.minDays, max: d.maxDays });
}

/** The one-line row subtitle: "Sow: Sep – Mar · Harvest: Jan – Jul · 110 days" or "Harvest: Nov – Feb · tree crop". */
export function cropRowSubtitle(season: CropSeason): string {
  const parts: string[] = [];
  if (season.sowMonths.length > 0) {
    parts.push(t('farmer.tohfaCalendar.crops.row.sow', { months: monthRunsLabel(season.sowMonths) }));
  }
  if (season.harvestMonths.length > 0) {
    parts.push(t('farmer.tohfaCalendar.crops.row.harvest', { months: monthRunsLabel(season.harvestMonths) }));
  }
  if (season.harvestSeasonOnly) {
    parts.push(t('farmer.tohfaCalendar.crops.row.treeCrop'));
  } else if (season.duration !== null) {
    parts.push(
      season.duration.minDays === season.duration.maxDays
        ? t('farmer.tohfaCalendar.crops.row.days', { days: season.duration.minDays })
        : t('farmer.tohfaCalendar.crops.row.daysRange', { min: season.duration.minDays, max: season.duration.maxDays }),
    );
  }
  return parts.join(t('farmer.tohfaCalendar.crops.row.separator'));
}

/**
 * BR-294 item 7: a crop row's screen-reader label, which replaces the row's
 * visible text: name, category, sowing and harvest months, days to harvest.
 */
export function cropRowA11yLabel(name: string, category: string | null, season: CropSeason): string {
  const parts: string[] = [];
  if (category !== null) parts.push(category);
  if (season.sowMonths.length > 0) parts.push(t('farmer.tohfaCalendar.crops.row.sow', { months: monthRunsLabel(season.sowMonths) }));
  if (season.harvestMonths.length > 0) {
    parts.push(t('farmer.tohfaCalendar.crops.row.harvest', { months: monthRunsLabel(season.harvestMonths) }));
  }
  if (season.harvestSeasonOnly) parts.push(t('farmer.tohfaCalendar.crops.row.treeCrop'));
  parts.push(durationText(season));
  return t('farmer.tohfaCalendar.crops.a11y.row', { name, details: parts.join(t('farmer.tohfaCalendar.crops.listSeparator')) });
}

/** BR-294 item 7: an own planting row's label: name, plot, status and the harvest text (with "estimated"). */
export function ownRowA11yLabel(name: string, plot: string, status: string, harvest: string): string {
  return t('farmer.tohfaCalendar.crops.a11y.row', {
    name,
    details: [plot, status, harvest].join(t('farmer.tohfaCalendar.crops.listSeparator')),
  });
}

/** "Harvest 29 Dec", "Harvest 3 Jan (estimated)", or "No harvest date yet". `withYear` adds the year. */
export function harvestDateText(harvest: OwnHarvestDate | null, withYear = false): string {
  if (harvest === null) return t('farmer.tohfaCalendar.crops.own.noDate');
  const date = withYear ? formatDayMonthYear(harvest.date) : formatDayMonth(harvest.date);
  return harvest.estimated
    ? t('farmer.tohfaCalendar.crops.own.harvestEstimated', { date })
    : t('farmer.tohfaCalendar.crops.own.harvest', { date });
}

const STATUS_KEYS: Record<FarmCropStatus, TranslationKey | null> = {
  PLANNED: 'farmer.crops.status.planned',
  GROWING: 'farmer.crops.status.growing',
  HARVESTED: 'farmer.crops.status.harvested',
  FAILED: null,
};

/** The existing farmer crop status labels (Planned / Growing / Harvested). */
export function plantingStatusLabel(status: FarmCropStatus): string {
  const key = STATUS_KEYS[status];
  return key === null ? status : t(key);
}

const EVENT_TYPE_KEYS: Record<PlatformEventType, TranslationKey> = {
  WORKSHOP: 'farmer.tohfaCalendar.eventType.WORKSHOP',
  TRAINING: 'farmer.tohfaCalendar.eventType.TRAINING',
  COMMUNITY_MEET: 'farmer.tohfaCalendar.eventType.COMMUNITY_MEET',
  MARKET_DAY: 'farmer.tohfaCalendar.eventType.MARKET_DAY',
  OTHER: 'farmer.tohfaCalendar.eventType.OTHER',
};

export function eventTypeLabel(type: PlatformEventType): string {
  return t(EVENT_TYPE_KEYS[type]);
}

// ── BR-292 month grid ───────────────────────────────────────────────────────

/** 0 = Sunday. The weather screen's Tamil-reviewed day names (short for the grid heading, full for labels). */
const WEEKDAY_SHORT_KEYS: readonly TranslationKey[] = [
  'farmer.weather.dayShort.sun',
  'farmer.weather.dayShort.mon',
  'farmer.weather.dayShort.tue',
  'farmer.weather.dayShort.wed',
  'farmer.weather.dayShort.thu',
  'farmer.weather.dayShort.fri',
  'farmer.weather.dayShort.sat',
];

const WEEKDAY_FULL_KEYS: readonly TranslationKey[] = [
  'farmer.weather.dayFull.sun',
  'farmer.weather.dayFull.mon',
  'farmer.weather.dayFull.tue',
  'farmer.weather.dayFull.wed',
  'farmer.weather.dayFull.thu',
  'farmer.weather.dayFull.fri',
  'farmer.weather.dayFull.sat',
];

/** 0 -> "Sun" / "ஞாயி". */
export function weekdayShort(weekday: number): string {
  const key = WEEKDAY_SHORT_KEYS[weekday];
  return key === undefined ? String(weekday) : t(key);
}

/** "Tuesday, 29 Dec 2026": the day list's heading and the start of a day cell's label. */
export function dayTitle(iso: string, weekday: number): string {
  const key = WEEKDAY_FULL_KEYS[weekday];
  return t('farmer.tohfaCalendar.crops.day.title', {
    weekday: key === undefined ? '' : t(key),
    date: formatDayMonthYear(iso),
  });
}

/** A day cell's accessibility label: its date, "today" when it is, and how many items it carries. */
export function dayCellLabel(iso: string, weekday: number, count: number, isToday: boolean): string {
  const items =
    count === 0
      ? t('farmer.tohfaCalendar.crops.grid.items.none')
      : count === 1
        ? t('farmer.tohfaCalendar.crops.grid.items.one')
        : t('farmer.tohfaCalendar.crops.grid.items.many', { count });
  const date = dayTitle(iso, weekday);
  return isToday
    ? t('farmer.tohfaCalendar.crops.grid.a11yToday', { date, items })
    : t('farmer.tohfaCalendar.crops.grid.a11yDay', { date, items });
}
