/**
 * BR-290: the TOHFA Calendar's crop-by-crop view (brief 19, M1).
 *
 * Which crops are good to sow in a month, which are in their harvest season, and
 * which of the farmer's own plantings are due, all computed on the phone from
 * responses a farmer can already read (the crop master and their own plantings).
 * There is deliberately no calendar endpoint: the crop master is ~30 rows, this
 * maths is pure, and it adds no new read surface or permission.
 *
 * Pure TypeScript: no React, no API calls, no t(). It returns numbers, dates and
 * flags; the screens translate. It stays farmer-local (not @tohfa/shared-types):
 * the server computes none of it, shared-types has no test runner, and the admin
 * crop form keeps its own duration parser (another team's code, which the farmer
 * role may not import anyway; see src/tests/cross_role_import_guard.test.ts).
 *
 * BR-136 is untouched: nothing here reads or derives a community figure.
 */
import { addDaysIso, todayInKolkata } from '../certifications/certificationForm';
import { deriveCropCategories, filterByCropCategory, type CategorizedCrop } from '../farm/crops/cropCategories';
import type { CropMasterResponse, FarmCropStatus, PlotFarmCrop } from '../../api/crops';
import type { FarmerCalendarItem } from '../../api/calendar';

export { addDaysIso, todayInKolkata };

/**
 * The owner decisions of brief 19 that are still pending (D1, D4, D6, D7). They
 * are UI switches, not business thresholds, so they live here in one place
 * rather than in system_config. Change one only on the owner's word.
 */
export const TOHFA_CALENDAR_DEFAULTS = {
  /** D1: a perennial crop's season_months are its harvest season (no sowing months, no shift). */
  perennialSeasonIsHarvest: true,
  /** D6: the crop month picker does not drive the community "Month planted" filter. */
  monthDrivesCommunity: false,
  /** D7: the month picker reaches this many months back and ahead of today. */
  monthRange: 12,
  /** D4: harvested plantings older than this many days before today are not listed. */
  harvestedLookbackDays: 365,
} as const;

export interface TohfaCalendarOptions {
  perennialSeasonIsHarvest: boolean;
  monthDrivesCommunity: boolean;
  monthRange: number;
  harvestedLookbackDays: number;
}

// ── Year-month arithmetic ───────────────────────────────────────────────────

/** A calendar month; `month` is 1-12. */
export interface YearMonth {
  year: number;
  month: number;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Shift by whole months, wrapping the year (Dec + 1 = Jan of the next year). */
export function shiftYearMonth(ym: YearMonth, delta: number): YearMonth {
  const index = ym.year * 12 + (ym.month - 1) + delta;
  return { year: Math.floor(index / 12), month: (((index % 12) + 12) % 12) + 1 };
}

/** Months from `a` to `b` (positive when b is later). */
export function monthsBetween(a: YearMonth, b: YearMonth): number {
  return (b.year - a.year) * 12 + (b.month - a.month);
}

export function sameYearMonth(a: YearMonth, b: YearMonth): boolean {
  return a.year === b.year && a.month === b.month;
}

/** 'YYYY-MM-DD' -> its year and month. */
export function yearMonthOfIso(iso: string): YearMonth {
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)) };
}

/** True when the calendar date falls inside the month (a `YYYY-MM` prefix compare; no time zone shifting). */
export function isInYearMonth(iso: string, ym: YearMonth): boolean {
  return iso.slice(0, 7) === `${ym.year}-${pad2(ym.month)}`;
}

/** D7: the picker may move from `ym` by `delta` only within `monthRange` months of `today`. */
export function canShiftYearMonth(
  ym: YearMonth,
  delta: number,
  today: YearMonth,
  opts: Pick<TohfaCalendarOptions, 'monthRange'> = TOHFA_CALENDAR_DEFAULTS,
): boolean {
  return Math.abs(monthsBetween(today, shiftYearMonth(ym, delta))) <= opts.monthRange;
}

/** BR-291b: the first and last calendar day of the month, as the calendar endpoint's `from` / `to`. */
export function monthBounds(ym: YearMonth): { from: string; to: string } {
  // Day 0 of the next month is the last day of this one (UTC, so no local zone shift).
  const lastDay = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const prefix = `${ym.year}-${pad2(ym.month)}`;
  return { from: `${prefix}-01`, to: `${prefix}-${pad2(lastDay)}` };
}

// ── Months and durations ────────────────────────────────────────────────────

/** Integers 1-12 only, de-duplicated and sorted; null / undefined -> []. */
export function normaliseMonths(months: readonly number[] | null | undefined): number[] {
  if (!months) return [];
  return [...new Set(months.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b);
}

export interface ParsedDuration {
  minDays: number;
  maxDays: number;
}

const DURATION_MIN_DAYS = 1;
const DURATION_MAX_DAYS = 3650;
const SINGLE_DURATION = /^(\d{1,4})\s*(?:days?)?$/;
const RANGE_DURATION = /^(\d{1,4})\s*(?:-|–|to)\s*(\d{1,4})\s*(?:days?)?$/;

const validDays = (n: number): boolean => Number.isInteger(n) && n >= DURATION_MIN_DAYS && n <= DURATION_MAX_DAYS;

/**
 * D2: `crop_master.duration_days` is free text ("70 days" from the seed and the
 * admin form; "90 - 120 days" in the spec example). Only these shapes are read;
 * anything else ("3 months", "0 days", a reversed range) is "not set" and is
 * never guessed, so the crop simply shows no derived harvest months.
 */
export function parseDurationDays(text: string | null | undefined): ParsedDuration | null {
  if (typeof text !== 'string') return null;
  const value = text.trim().toLowerCase();
  const single = SINGLE_DURATION.exec(value);
  if (single) {
    const days = Number(single[1]);
    return validDays(days) ? { minDays: days, maxDays: days } : null;
  }
  const range = RANGE_DURATION.exec(value);
  if (range) {
    const min = Number(range[1]);
    const max = Number(range[2]);
    return validDays(min) && validDays(max) && min <= max ? { minDays: min, maxDays: max } : null;
  }
  return null;
}

/** D3: whole months after sowing for a number of days (45 d -> 1, 70 d -> 2, 110 d -> 4). */
export function monthOffsetForDays(days: number): number {
  return Math.round((days * 12) / 365);
}

export interface CropSeason {
  sowMonths: number[];
  harvestMonths: number[];
  /** The server marks the crop perennial (S1 `isPerennial`); missing reads as false. */
  perennial: boolean;
  /** D1 applied: the stored months are the harvest season, so there are no sowing months. */
  harvestSeasonOnly: boolean;
  duration: ParsedDuration | null;
}

export interface CropSeasonInput {
  seasonMonths: readonly number[] | null | undefined;
  durationDays?: string | null | undefined;
  isPerennial?: boolean | undefined;
}

/**
 * D1 + D3. For an annual crop `season_months` are its sowing months, and its
 * harvest months are every sowing month shifted by each whole-month offset from
 * the shortest to the longest duration, wrapping the year. For a perennial crop
 * (D1 default) the stored months are its harvest season, unshifted.
 */
export function cropSeason(crop: CropSeasonInput, opts: Pick<TohfaCalendarOptions, 'perennialSeasonIsHarvest'> = TOHFA_CALENDAR_DEFAULTS): CropSeason {
  const months = normaliseMonths(crop.seasonMonths);
  const duration = parseDurationDays(crop.durationDays);
  const perennial = crop.isPerennial === true;

  if (perennial && opts.perennialSeasonIsHarvest) {
    return { sowMonths: [], harvestMonths: months, perennial, harvestSeasonOnly: true, duration };
  }

  const harvest = new Set<number>();
  if (duration !== null) {
    const fromOffset = monthOffsetForDays(duration.minDays);
    const toOffset = monthOffsetForDays(duration.maxDays);
    for (const sow of months) {
      for (let offset = fromOffset; offset <= toOffset; offset += 1) {
        harvest.add(((sow - 1 + offset) % 12) + 1);
      }
    }
  }
  return {
    sowMonths: months,
    harvestMonths: [...harvest].sort((a, b) => a - b),
    perennial,
    harvestSeasonOnly: false,
    duration,
  };
}

/**
 * Contiguous runs of months, wrapping the year end, for "Sow: Sep – Mar".
 * [11,12,1,2] -> [{11,2}]; all twelve -> [{1,12}]. Sorted by first month.
 */
export function monthRuns(months: readonly number[]): Array<{ from: number; to: number }> {
  const sorted = normaliseMonths(months);
  if (sorted.length === 0) return [];
  if (sorted.length === 12) return [{ from: 1, to: 12 }];

  const runs: Array<{ from: number; to: number }> = [];
  for (const m of sorted) {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.to === m - 1) last.to = m;
    else runs.push({ from: m, to: m });
  }
  const first = runs[0]!;
  const last = runs[runs.length - 1]!;
  if (runs.length > 1 && first.from === 1 && last.to === 12) {
    runs.shift();
    last.to = first.to;
  }
  return runs.sort((a, b) => a.from - b.from);
}

// ── Crops ───────────────────────────────────────────────────────────────────

/** The crop-master fields the calendar renders, plus its computed season. */
export interface CalendarCrop extends CategorizedCrop {
  id: string;
  name: string;
  nameTa: string | null;
  categorySlug: string | null;
  categoryName: string | null;
  imageUrl: string | null;
  seasonMonths: number[] | null;
  durationDays: string | null;
  isPerennial: boolean;
  season: CropSeason;
}

/**
 * A crop-master item as the calendar uses it; missing optional fields read as
 * null / false. One argument only, so `items.map(toCalendarCrop)` is safe; the
 * D1 switch is read from TOHFA_CALENDAR_DEFAULTS.
 */
export function toCalendarCrop(crop: CropMasterResponse): CalendarCrop {
  const base = {
    id: crop.id,
    name: crop.name,
    nameTa: crop.nameTa ?? null,
    categorySlug: crop.categorySlug ?? null,
    categoryName: crop.categoryName ?? null,
    imageUrl: crop.imageUrl ?? null,
    seasonMonths: crop.seasonMonths ?? null,
    durationDays: crop.durationDays ?? null,
    isPerennial: crop.isPerennial === true,
  };
  return { ...base, season: cropSeason(base) };
}

/** D11: the Tamil name when the language is Tamil and the crop has one. */
export function cropDisplayName(crop: { name: string; nameTa?: string | null | undefined }, locale: string): string {
  return locale === 'ta' && crop.nameTa ? crop.nameTa : crop.name;
}

// ── The farmer's own plantings ──────────────────────────────────────────────

export interface OwnPlanting extends CategorizedCrop {
  farmCropId: string;
  cropMasterId: string;
  cropName: string;
  cropNameTa: string | null;
  categorySlug: string | null;
  categoryName: string | null;
  plotName: string;
  status: FarmCropStatus;
  plantedOn: string | null;
  expectedHarvestOn: string | null;
  actualHarvestOn: string | null;
  cropImageUrl: string | null;
}

export function toOwnPlanting({ plot, crop }: PlotFarmCrop): OwnPlanting {
  return {
    farmCropId: crop.id,
    cropMasterId: crop.cropMasterId,
    cropName: crop.cropName,
    cropNameTa: crop.cropNameTa ?? null,
    categorySlug: crop.categorySlug ?? null,
    categoryName: crop.categoryName ?? null,
    plotName: plot.name,
    status: crop.status,
    plantedOn: crop.plantedOn,
    expectedHarvestOn: crop.expectedHarvestOn,
    actualHarvestOn: crop.actualHarvestOn,
    cropImageUrl: crop.cropImageUrl ?? null,
  };
}

export interface OwnHarvestDate {
  date: string;
  /** True when no date was recorded and it was worked out as planted + the crop's shortest duration. */
  estimated: boolean;
}

/**
 * D4: the date a planting is (or was) harvested.
 * HARVESTED -> actual, else expected. PLANNED / GROWING -> expected, else
 * planted + the shortest duration (estimated), else none. FAILED -> never.
 */
export function ownHarvestDate(
  planting: Pick<OwnPlanting, 'status' | 'plantedOn' | 'expectedHarvestOn' | 'actualHarvestOn'>,
  duration: ParsedDuration | null,
): OwnHarvestDate | null {
  if (planting.status === 'FAILED') return null;
  if (planting.status === 'HARVESTED') {
    const date = planting.actualHarvestOn ?? planting.expectedHarvestOn;
    return date ? { date: date.slice(0, 10), estimated: false } : null;
  }
  if (planting.expectedHarvestOn) return { date: planting.expectedHarvestOn.slice(0, 10), estimated: false };
  if (planting.plantedOn && duration !== null) {
    return { date: addDaysIso(planting.plantedOn.slice(0, 10), duration.minDays), estimated: true };
  }
  return null;
}

/** D4: a harvested planting is listed only within the lookback; others are always listed (FAILED never). */
function isListedPlanting(planting: OwnPlanting, harvest: OwnHarvestDate | null, today: string, lookbackDays: number): boolean {
  if (planting.status === 'FAILED') return false;
  if (planting.status !== 'HARVESTED') return true;
  return harvest !== null && harvest.date >= addDaysIso(today, -lookbackDays);
}

export interface OwnHarvestRow {
  planting: OwnPlanting;
  /**
   * The harvest date, or null for a PLANNED / GROWING planting with no date at
   * all (BR-294 item 8: listed in today's month as "No harvest date yet", never
   * on a grid day).
   */
  date: string | null;
  estimated: boolean;
}

export interface OwnPlantingRow {
  planting: OwnPlanting;
  harvest: OwnHarvestDate | null;
}

/**
 * D13: the farmer's plantings of one crop for the detail screen: every
 * PLANNED / GROWING one plus HARVESTED ones within the lookback, newest planting
 * first (undated plantings last).
 */
export function ownPlantingsForCrop(
  plantings: readonly OwnPlanting[],
  cropMasterId: string,
  today: string,
  duration: ParsedDuration | null,
  opts: Pick<TohfaCalendarOptions, 'harvestedLookbackDays'> = TOHFA_CALENDAR_DEFAULTS,
): OwnPlantingRow[] {
  return plantings
    .filter((p) => p.cropMasterId === cropMasterId)
    .map((planting) => ({ planting, harvest: ownHarvestDate(planting, duration) }))
    .filter((row) => isListedPlanting(row.planting, row.harvest, today, opts.harvestedLookbackDays))
    .sort((a, b) => (b.planting.plantedOn ?? '').localeCompare(a.planting.plantedOn ?? ''));
}

/** Where the farmer's plantings are: still loading, failed, or loaded. */
export type PlantingsLoadState = 'loading' | 'ready' | 'error';

/**
 * The crop detail's route params (routes/routeParams.ts `TohfaCalendarCrop`):
 * handed over whole by the calendar, so the detail does not refetch the crop
 * master or walk every plot again. `plantingsState` says whether the
 * calendar's plantings were still loading, failed or loaded when the crop was
 * tapped (BR-294 item 5); when they were not loaded the detail loads them
 * itself, so it never says "could not load" while they are only on their way.
 */
export interface TohfaCalendarCropParams {
  crop: CalendarCrop;
  ym: YearMonth;
  plantings: OwnPlanting[];
  plantingsState: PlantingsLoadState;
}

/**
 * BR-294 items 1-2: what the calendar screen writes into its own history entry
 * when it opens a crop, so Back puts the farmer where they were (month, chip,
 * open lists, tapped day) and reuses what was already loaded instead of
 * fetching everything again. It lives only in the in-memory route history
 * (dropped on sign-out, never persisted). A list is null when it was not
 * loaded at that moment; `loadedAt` decides whether the lists are still fresh
 * (TOHFA_CALENDAR_REUSE_MS in useTohfaCalendarCrops.ts).
 */
export interface TohfaCalendarReturnState {
  ym: YearMonth;
  category: string | null;
  openLists: Readonly<Record<'own' | 'sow' | 'harvest', boolean>>;
  selectedDay: string | null;
  loadedAt: number;
  crops: CalendarCrop[] | null;
  plantings: { items: OwnPlanting[]; complete: boolean } | null;
  events: { ym: YearMonth; items: PlatformEventRow[] } | null;
}

/**
 * BR-294 item 8: the farmer's active and harvested plantings as one list, each
 * planting once. A planting whose status changed between the two status
 * queries comes back from both; the HARVESTED copy wins because a planting's
 * status only moves forward to HARVESTED. Without this the same farmCropId was
 * listed (and counted) twice and React saw a duplicate key.
 */
export function mergeOwnPlantings(active: readonly OwnPlanting[], harvested: readonly OwnPlanting[]): OwnPlanting[] {
  const harvestedIds = new Set(harvested.map((p) => p.farmCropId));
  const seen = new Set<string>();
  const merged: OwnPlanting[] = [];
  for (const planting of [...active.filter((p) => !harvestedIds.has(p.farmCropId)), ...harvested]) {
    if (seen.has(planting.farmCropId)) continue;
    seen.add(planting.farmCropId);
    merged.push(planting);
  }
  return merged;
}

// ── The month view ──────────────────────────────────────────────────────────

export interface MonthView {
  yourHarvests: OwnHarvestRow[];
  sow: CalendarCrop[];
  harvest: CalendarCrop[];
}

export interface MonthViewInput {
  crops: readonly CalendarCrop[];
  plantings: readonly OwnPlanting[];
  ym: YearMonth;
  /** Today, YYYY-MM-DD (Asia/Kolkata). */
  today: string;
  /** Category chip key, or null for "All". */
  category: string | null;
  /** Display language, for name ordering (D5). Defaults to English. */
  locale?: string;
  opts?: Pick<TohfaCalendarOptions, 'harvestedLookbackDays'>;
}

/**
 * D5: the three lists of the month view. The category chip filters all three.
 * Crops are ordered by the chip order of their category, then by display name.
 *
 * BR-294 item 8: a PLANNED / GROWING planting with no harvest date at all (no
 * expected date, and no planted date + duration, e.g. because its crop was
 * retired from the crop master so its duration is unknown) used to vanish from
 * every month. It is now listed in today's month only, after the dated rows,
 * as "No harvest date yet".
 */
export function buildMonthView(input: MonthViewInput): MonthView {
  const { crops, plantings, ym, today, category } = input;
  const locale = input.locale ?? 'en';
  const lookbackDays = (input.opts ?? TOHFA_CALENDAR_DEFAULTS).harvestedLookbackDays;

  const categoryOrder = new Map(deriveCropCategories(crops).map((c, i) => [c.key, i]));
  const rank = (crop: CalendarCrop): number =>
    categoryOrder.get(crop.categorySlug ?? '') ?? categoryOrder.size;
  const ordered = filterByCropCategory(crops, category).sort(
    (a, b) => rank(a) - rank(b) || cropDisplayName(a, locale).localeCompare(cropDisplayName(b, locale)),
  );

  const durationById = new Map(crops.map((c) => [c.id, c.season.duration]));
  const yourHarvests: OwnHarvestRow[] = [];
  const undated: OwnHarvestRow[] = [];
  const isTodaysMonth = isInYearMonth(today, ym);
  for (const planting of filterByCropCategory(plantings, category)) {
    const harvest = ownHarvestDate(planting, durationById.get(planting.cropMasterId) ?? null);
    if (harvest === null) {
      // FAILED and dateless HARVESTED plantings stay hidden (D4); only a live planting has a harvest still to come.
      if (isTodaysMonth && (planting.status === 'PLANNED' || planting.status === 'GROWING')) {
        undated.push({ planting, date: null, estimated: false });
      }
      continue;
    }
    if (!isListedPlanting(planting, harvest, today, lookbackDays)) continue;
    if (!isInYearMonth(harvest.date, ym)) continue;
    yourHarvests.push({ planting, date: harvest.date, estimated: harvest.estimated });
  }
  yourHarvests.sort(
    (a, b) => (a.date ?? '').localeCompare(b.date ?? '') || a.planting.cropName.localeCompare(b.planting.cropName),
  );
  undated.sort((a, b) => a.planting.cropName.localeCompare(b.planting.cropName));
  yourHarvests.push(...undated);

  return {
    yourHarvests,
    sow: ordered.filter((c) => c.season.sowMonths.includes(ym.month)),
    harvest: ordered.filter((c) => c.season.harvestMonths.includes(ym.month)),
  };
}

// ── Platform events (M4, BR-291) ────────────────────────────────────────────

export type PlatformEventType = 'WORKSHOP' | 'TRAINING' | 'COMMUNITY_MEET' | 'MARKET_DAY' | 'OTHER';
const EVENT_TYPES: readonly PlatformEventType[] = ['WORKSHOP', 'TRAINING', 'COMMUNITY_MEET', 'MARKET_DAY', 'OTHER'];

export interface PlatformEventRow {
  id: string;
  /** Admin text, shown as typed (not translated). */
  title: string;
  description: string | null;
  date: string;
  eventType: PlatformEventType;
  /** 'HH:MM', or null when the event has no time. */
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
}

const metaString = (metadata: Record<string, unknown> | undefined, key: string): string | null => {
  const value = metadata?.[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
};

/**
 * BR-291a: the admin platform events among the farmer calendar's items, in date
 * then start-time order. CROP_HARVEST items are ignored on purpose: the crop
 * lists already cover the farmer's own harvests, with pictures and Tamil names.
 */
export function platformEventsOf(items: readonly FarmerCalendarItem[]): PlatformEventRow[] {
  return items
    .filter((item) => item.category === 'PLATFORM_EVENT')
    .map((item) => {
      const type = metaString(item.metadata, 'eventType');
      return {
        id: item.id,
        title: item.title,
        description: item.description,
        date: item.date.slice(0, 10),
        eventType: EVENT_TYPES.includes(type as PlatformEventType) ? (type as PlatformEventType) : 'OTHER',
        startTime: metaString(item.metadata, 'startTime')?.slice(0, 5) ?? null,
        endTime: metaString(item.metadata, 'endTime')?.slice(0, 5) ?? null,
        locationName: metaString(item.metadata, 'locationName'),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''));
}
