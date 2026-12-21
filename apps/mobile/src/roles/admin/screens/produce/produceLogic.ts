/**
 * Pure decisions behind the produce screens: calendar grid, form parsing and
 * the KPI counts. No React, no react-native, so it is unit-tested in plain
 * Node (tests/produce_logic.test.ts).
 */
import type {
  CropMasterDto,
  DiaryCategoryWithSubsDto,
  PlatformEventListDto,
  ProduceCalendarDto,
  ProduceCalendarEventDto,
  ProduceEventActivityDto,
  ProduceEventType,
} from '../../api/produce';
import { t, type TranslationKey } from '../../i18n';
import { ADMIN_NO_VALUE } from '../../utils/noValue';

/** The one placeholder for a value the backend does not supply yet. */
export const PRODUCE_DASH = ADMIN_NO_VALUE;

export interface YearMonth {
  year: number;
  /** 1..12 */
  month: number;
}

export function monthParam({ year, month }: YearMonth): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function dayParam({ year, month }: YearMonth, day: number): string {
  return `${monthParam({ year, month })}-${String(day).padStart(2, '0')}`;
}

export function shiftMonth({ year, month }: YearMonth, delta: number): YearMonth {
  const zeroBased = year * 12 + (month - 1) + delta;
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 };
}

export function yearMonthOf(isoDate: string): YearMonth {
  return { year: Number(isoDate.slice(0, 4)), month: Number(isoDate.slice(5, 7)) };
}

export function daysInMonth({ year, month }: YearMonth): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Monday-first grid cells: leading blanks, the days, trailing blanks to a full week. */
export function monthCells(ym: YearMonth): (number | null)[] {
  const firstWeekday = new Date(Date.UTC(ym.year, ym.month - 1, 1)).getUTCDay(); // 0 = Sunday
  const lead = (firstWeekday + 6) % 7;
  const cells: (number | null)[] = Array.from({ length: lead }, () => null);
  const total = daysInMonth(ym);
  for (let d = 1; d <= total; d += 1) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export interface DayMarks {
  planting: boolean;
  growthStage: boolean;
  harvest: boolean;
  /** A farm diary activity was recorded that day. */
  activity: boolean;
}

/** Which recorded events fall on `isoDate` (harvest = a RECORDED harvest, never a forecast). */
export function dayMarks(calendar: ProduceCalendarDto | undefined, isoDate: string): DayMarks {
  const day = calendar?.days.find((d) => d.date === isoDate);
  return {
    planting: (day?.planting ?? 0) > 0,
    growthStage: (day?.growthStage ?? 0) > 0,
    harvest: (day?.harvest ?? 0) > 0,
    // Absent on a server older than the ACTIVITY event type: no activity, not an error.
    activity: (day?.activity ?? 0) > 0,
  };
}

/** Joins the parts of a calendar card's meta line. */
export const PRODUCE_META_SEPARATOR = ' · ';

const EVENT_TITLE_KEY: Record<ProduceEventType, TranslationKey> = {
  PLANTING: 'produce.event.PLANTING',
  GROWTH_STAGE: 'produce.event.GROWTH_STAGE',
  HARVEST: 'produce.event.HARVEST',
  ACTIVITY: 'produce.event.ACTIVITY',
};

/** A taxonomy name in the app language: the Tamil name when the app is in Tamil and one exists, else English. */
export function localizedTaxonomyName(name: string, nameTa: string | null | undefined, locale: string): string {
  return locale === 'ta' && typeof nameTa === 'string' && nameTa.trim() !== '' ? nameTa : name;
}

/** The diary activity of an ACTIVITY item, or null (any other type, or a server that left it out). */
function activityOf(item: ProduceCalendarEventDto): ProduceEventActivityDto | null {
  return item.eventType === 'ACTIVITY' && item.activity != null ? item.activity : null;
}

/**
 * A calendar card's title: an ACTIVITY item is titled with its sub-activity
 * (data, so `text`); every other type with a catalogue key. An ACTIVITY item
 * missing its `activity`, or an eventType this build does not know (a newer
 * server), gets a neutral key so the list never crashes on version skew.
 */
export function produceEventTitle(item: ProduceCalendarEventDto, locale: string): { key: TranslationKey } | { text: string } {
  const activity = activityOf(item);
  if (activity !== null) {
    return { text: localizedTaxonomyName(activity.subActivityName, activity.subActivityNameTa, locale) };
  }
  const key = Object.prototype.hasOwnProperty.call(EVENT_TITLE_KEY, item.eventType)
    ? EVENT_TITLE_KEY[item.eventType]
    : undefined;
  return { key: key ?? 'produce.event.other' };
}

/** A calendar card's meta line: Crop · Farmer · Zone · Plot, prefixed with the diary category for ACTIVITY. */
export function produceEventMeta(item: ProduceCalendarEventDto, locale: string): string {
  // A FARM diary entry (livestock / farm maintenance) has no crop, and its field is optional (null = whole farm).
  const crop = item.record.crop?.name ?? t('produce.activity.farm');
  const plot = item.record.plot?.name ?? t('produce.activity.wholeFarm');
  const parts = [crop, item.record.farmer.name, item.record.zone?.name ?? PRODUCE_DASH, plot];
  const activity = activityOf(item);
  if (activity !== null) parts.unshift(localizedTaxonomyName(activity.categoryName, activity.categoryNameTa, locale));
  return parts.join(PRODUCE_META_SEPARATOR);
}

/** Cycle a dropdown: All (undefined) -> first option -> ... -> last -> All. */
export function nextOption<T extends string>(ids: readonly T[], current: T | undefined): T | undefined {
  if (ids.length === 0) return undefined;
  if (current === undefined) return ids[0];
  const idx = ids.indexOf(current);
  return idx < 0 || idx === ids.length - 1 ? undefined : ids[idx + 1];
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

function isRealDay(y: number, m: number, d: number): boolean {
  if (y < 1 || m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth({ year: y, month: m });
}

/** DD-MM-YYYY (the design's date format) to YYYY-MM-DD, or null when not a real day. */
export function parseDdMmYyyy(input: string): string | null {
  const m = /^\s*(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s*$/.exec(input);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (!isRealDay(y, mo, d)) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "10:00", "10:00 AM", "1:30 pm" to 24-hour HH:MM, or null. */
export function parseClock(input: string): string | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*([AaPp][Mm])?\s*$/.exec(input);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const meridiem = m[3]?.toUpperCase();
  if (min > 59) return null;
  if (meridiem !== undefined) {
    if (h < 1 || h > 12) return null;
    if (meridiem === 'AM' && h === 12) h = 0;
    if (meridiem === 'PM' && h !== 12) h += 12;
  } else if (h > 23) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** A diary taxonomy key from a display name: lowercase letters, digits and "_" (farm-diary.schema.ts). */
export function taxonomyKeyFrom(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

/** The longest key the server accepts for a diary sub-activity (DiarySubActivityCreateRequest). */
const DIARY_KEY_MAX = 80;

/**
 * A sub-activity key: `<categoryKey>.<name slug>` (docs/openapi.yaml), the same
 * convention Add Activity Category uses. A name with no latin letters or digits
 * (Tamil only) falls back to `fallback`. Cut to the server's 80 characters.
 */
export function diarySubKeyFrom(categoryKey: string, name: string, fallback: number): string {
  return `${categoryKey}.${taxonomyKeyFrom(name) || String(fallback)}`.slice(0, DIARY_KEY_MAX);
}

/**
 * Why a typed sub-activity name cannot be added, or null. Duplicates are judged
 * against every sub-activity the category already has (inactive ones too, they
 * keep their key) and against names added in this session: same name in either
 * language ignoring case, or, when the category key is known, a key that would
 * collide with an existing one.
 */
export function subActivityNameProblem(
  raw: string,
  existing: readonly { key?: string | undefined; name?: string | undefined; nameTa?: string | null | undefined }[],
  added: readonly string[],
  categoryKey: string | undefined,
): 'empty' | 'duplicate' | null {
  const name = raw.trim();
  if (name === '') return 'empty';
  const lower = name.toLowerCase();
  const slug = taxonomyKeyFrom(name);
  const sameName = (other: string | null | undefined) => typeof other === 'string' && other.trim().toLowerCase() === lower;
  if (existing.some((s) => sameName(s.name) || sameName(s.nameTa))) return 'duplicate';
  if (added.some((a) => sameName(a) || (slug !== '' && taxonomyKeyFrom(a) === slug))) return 'duplicate';
  if (categoryKey !== undefined && slug !== '') {
    const candidate = diarySubKeyFrom(categoryKey, name, 0);
    if (existing.some((s) => s.key === candidate)) return 'duplicate';
  }
  return null;
}

/** A server date (YYYY-MM-DD, or a full ISO timestamp) as the dd-mm-yyyy the event form reads; '' if it is not a date. */
export function isoToDdMmYyyy(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

// ---------------------------------------------------------------------------
// Crop taxonomy
// ---------------------------------------------------------------------------

/** The design's three category chips, and the seeded catalog slug each one means (db/seed/001_reference.sql). */
export const DESIGN_CROP_CATEGORIES = ['Vegetable', 'Fruit', 'Spice'] as const;
export type DesignCropCategory = (typeof DESIGN_CROP_CATEGORIES)[number];

export const CATEGORY_SLUG: Record<DesignCropCategory, string> = {
  Vegetable: 'vegetables',
  Fruit: 'fruits',
  Spice: 'spices',
};

export function designCategoryForSlug(slug: string | undefined): DesignCropCategory | undefined {
  return DESIGN_CROP_CATEGORIES.find((c) => CATEGORY_SLUG[c] === slug);
}

/** A category the crop filter offers: one per fetched catalog category, never a hardcoded list. */
export interface CropCategoryOption {
  id: string;
  slug: string;
  /** The category's own name, shown when it has no design label. */
  name: string;
  /** The design's label for the three seeded slugs, undefined for any other category. */
  design: DesignCropCategory | undefined;
}

/**
 * Filter options from GET /catalog/categories, in the API's order. Every
 * category is kept: the design's three are only the ones with a design label,
 * not the only ones that exist. Undefined (not loaded yet) gives no options.
 */
export function cropCategoryOptions(
  items: readonly { id: string; name: string; slug: string }[] | undefined,
): CropCategoryOption[] {
  return (items ?? []).map((c) => ({ id: c.id, slug: c.slug, name: c.name, design: designCategoryForSlug(c.slug) }));
}

export interface CropKpis {
  total: number;
  active: number;
  inactive: number;
}

export function cropKpis(items: readonly CropMasterDto[]): CropKpis {
  const active = items.filter((c) => c.isActive).length;
  return { total: items.length, active, inactive: items.length - active };
}

/**
 * The window of the RECENTLY ADDED (7D) tile. A display definition fixed by the
 * tile's own label, not a business threshold, so it is not in system_config.
 */
export const RECENTLY_ADDED_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Crops created within the last `days` days of `reference` (either an explicit
 * epoch ms for unit tests or an India YYYY-MM-DD date from `todayInIndia()`,
 * inclusive of the start of the `days`-day India window), boundary included. A
 * crop with no createdAt, or one that does not parse, is not counted.
 */
export function recentlyAddedCount(
  items: readonly { createdAt?: string | null | undefined }[],
  reference: number | string,
  days: number = RECENTLY_ADDED_DAYS,
): number {
  const since =
    typeof reference === 'string'
      ? Date.parse(`${reference}T00:00:00.000+05:30`) - (days - 1) * DAY_MS
      : reference - days * DAY_MS;
  return items.filter((c) => {
    if (typeof c.createdAt !== 'string') return false;
    const at = Date.parse(c.createdAt);
    return Number.isFinite(at) && at >= since;
  }).length;
}

// ---------------------------------------------------------------------------
// Diary activity taxonomy (GET /admin/diary/categories, BR-256)
// ---------------------------------------------------------------------------

export interface DiaryKpis {
  /** Every category, inactive included. */
  total: number;
  active: number;
  /** Every sub-activity under every category, inactive included. */
  subActivities: number;
  /** Categories that are no longer active (retired from the farmer's New Entry). */
  retired: number;
}

/** The four Diary activity tiles, counted from the list. Undefined before the list has loaded, so a tile draws a dash, never a false zero. */
export function diaryKpis(categories: readonly DiaryCategoryWithSubsDto[] | undefined): DiaryKpis | undefined {
  if (categories === undefined) return undefined;
  const active = categories.filter((c) => c.isActive === true).length;
  const subActivities = categories.reduce((sum, c) => sum + (c.subActivities?.length ?? 0), 0);
  return { total: categories.length, active, subActivities, retired: categories.length - active };
}

export interface DiarySubActivityRow {
  key: string;
  name: string;
  isActive: boolean;
}

export interface DiaryCategoryRow {
  key: string;
  name: string;
  isActive: boolean;
  subCount: number;
  subActivities: DiarySubActivityRow[];
}

/**
 * The Diary activity list as the screen draws it. The server's order is kept
 * (sortOrder then name, BR-256), so it is the order a farmer's New Entry shows.
 * Every field but `key` may be missing: the name falls back to the key and a
 * category with no sub-activities lists none. An entry with no key cannot be
 * told apart from another, so it is skipped. Search matches the category name
 * (either language), its key, or any sub-activity name.
 */
export function diaryRows(
  categories: readonly DiaryCategoryWithSubsDto[] | undefined,
  locale: string,
  query: string,
): DiaryCategoryRow[] {
  const rows: DiaryCategoryRow[] = [];
  for (const c of categories ?? []) {
    if (typeof c.key !== 'string' || c.key === '') continue;
    const subs: DiarySubActivityRow[] = [];
    const subSearch: (string | null | undefined)[] = [];
    for (const s of c.subActivities ?? []) {
      if (typeof s.key !== 'string' || s.key === '') continue;
      subs.push({ key: s.key, name: localizedTaxonomyName(s.name ?? s.key, s.nameTa, locale), isActive: s.isActive === true });
      subSearch.push(s.name, s.nameTa);
    }
    const matches = matchesSearch(query, c.key, c.name, c.nameTa, ...subSearch);
    if (!matches) continue;
    rows.push({
      key: c.key,
      name: localizedTaxonomyName(c.name ?? c.key, c.nameTa, locale),
      isActive: c.isActive === true,
      subCount: subs.length,
      subActivities: subs,
    });
  }
  return rows;
}

export function matchesSearch(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return fields.some((f) => typeof f === 'string' && f.toLowerCase().includes(q));
}

// ---------------------------------------------------------------------------
// Platform events
// ---------------------------------------------------------------------------

export interface EventKpis {
  total: number;
  /** null when not every event is loaded, so a count would be a partial one. */
  upcoming: number | null;
  published: number | null;
  draft: number | null;
}

export function eventKpis(list: PlatformEventListDto, today: string): EventKpis {
  const complete = list.items.length >= list.total;
  if (!complete) return { total: list.total, upcoming: null, published: null, draft: null };
  const published = list.items.filter((e) => e.isPublished).length;
  return {
    total: list.total,
    upcoming: list.items.filter((e) => e.eventDate >= today).length,
    published,
    draft: list.items.length - published,
  };
}

export function produceEventTypeKey(eventType: ProduceEventType): TranslationKey {
  const key = Object.prototype.hasOwnProperty.call(EVENT_TITLE_KEY, eventType) ? EVENT_TITLE_KEY[eventType] : undefined;
  return key ?? 'produce.event.other';
}

export function formatEventDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '';
  if (minutes < 60) return `${Math.round(minutes)}m`;
  const hrs = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem === 0 ? `${hrs}h` : `${hrs}h ${rem}m`;
}

export function formatActivityFieldLabel(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (spaced === '') return key;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function formatActivityFieldValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : null;
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  if (Array.isArray(value)) {
    const parts = value.map(formatActivityFieldValue).filter((v): v is string => v !== null);
    return parts.length > 0 ? parts.join(', ') : null;
  }
  return null;
}

export function countText(n: number | null | undefined): string {
  return typeof n === 'number' ? String(n) : PRODUCE_DASH;
}
