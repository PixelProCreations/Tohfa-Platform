/**
 * Pure decisions behind the Produce & Crop views: calendar grid, dates, counts, titles, list search and error
 * wording. Ported from the Super Admin mobile produceLogic.ts / produceParts.tsx (origin/Dev). No Angular, so
 * test/produce.logic.test.ts runs it in plain Node.
 */
import { isProduceStringKey, pt, type ProduceStringKey } from './produce.strings';
import type {
  CropMasterDto,
  DiaryCategoryWithSubsDto,
  PlatformEventListDto,
  ProduceCalendarDto,
  ProduceCalendarEventDto,
  ProduceEventActivityDto,
  ProduceEventType,
} from './produce.types';

/** The one placeholder for a value the backend does not supply yet. */
export const PRODUCE_DASH = '—';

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

const EVENT_TITLE_KEY: Record<ProduceEventType, ProduceStringKey> = {
  PLANTING: 'produce.event.PLANTING',
  GROWTH_STAGE: 'produce.event.GROWTH_STAGE',
  HARVEST: 'produce.event.HARVEST',
  ACTIVITY: 'produce.event.ACTIVITY',
};

/** A taxonomy name. The console is English only, so the Tamil name is never preferred here. */
export function taxonomyName(name: string | null | undefined, key: string): string {
  return name ?? key;
}

/** The diary activity of an ACTIVITY item, or null (any other type, or a server that left it out). */
function activityOf(item: ProduceCalendarEventDto): ProduceEventActivityDto | null {
  return item.eventType === 'ACTIVITY' && item.activity != null ? item.activity : null;
}

/**
 * A calendar card's title: an ACTIVITY item is titled with its sub-activity, every other type from the
 * catalogue. An eventType this build does not know (a newer server) gets a neutral word, never a crash.
 */
export function produceEventTitle(item: ProduceCalendarEventDto): string {
  const activity = activityOf(item);
  return activity !== null ? activity.subActivityName : pt(produceEventTypeKey(item.eventType));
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

// ---------------------------------------------------------------------------
// Crop taxonomy
// ---------------------------------------------------------------------------

/** The seeded catalog slugs with a design label (db/seed/001_reference.sql); any other category reads as its own name. */
const DESIGN_CATEGORY_LABEL = new Map<string, ProduceStringKey>([
  ['vegetables', 'produce.category.Vegetable'],
  ['fruits', 'produce.category.Fruit'],
  ['spices', 'produce.category.Spice'],
]);

/** Crop filter options from GET /catalog/categories, in the API's order: every category, never a fixed set. */
export function cropCategoryOptions(items: readonly { id: string; name: string; slug: string }[] | undefined): { id: string; label: string }[] {
  return (items ?? []).map((c) => {
    const key = DESIGN_CATEGORY_LABEL.get(c.slug);
    return { id: c.id, label: key === undefined ? c.name : pt(key) };
  });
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
  query: string,
): DiaryCategoryRow[] {
  const rows: DiaryCategoryRow[] = [];
  for (const c of categories ?? []) {
    if (typeof c.key !== 'string' || c.key === '') continue;
    const subs: DiarySubActivityRow[] = [];
    const subSearch: (string | null | undefined)[] = [];
    for (const s of c.subActivities ?? []) {
      if (typeof s.key !== 'string' || s.key === '') continue;
      subs.push({ key: s.key, name: taxonomyName(s.name, s.key), isActive: s.isActive === true });
      subSearch.push(s.name, s.nameTa);
    }
    const matches = matchesSearch(query, c.key, c.name, c.nameTa, ...subSearch);
    if (!matches) continue;
    rows.push({
      key: c.key,
      name: taxonomyName(c.name, c.key),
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

export function produceEventTypeKey(eventType: ProduceEventType): ProduceStringKey {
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
    return pt(value ? 'pc.yes' : 'pc.no');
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

// ---------------------------------------------------------------------------
// Dates (mobile produceParts.tsx, pricingMappers.ts)
// ---------------------------------------------------------------------------

const IST_OFFSET_MS = 330 * 60 * 1000;

/** Today's calendar day in India (YYYY-MM-DD), whatever the browser's zone. */
export function todayInIndia(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** `days` after an ISO day, as an ISO day. */
export function addDays(isoDay: string, days: number): string {
  const d = new Date(`${isoDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function monthName(prefix: 'produce.month' | 'produce.monthLong', month: number): string {
  const key = `${prefix}.${month}`;
  return isProduceStringKey(key) ? pt(key) : PRODUCE_DASH;
}

export function longMonthName(month: number): string {
  return monthName('produce.monthLong', month);
}

/** YYYY-MM-DD (or an ISO timestamp) as "1 Oct 2026"; a dash when absent or malformed. */
export function formatProduceDate(iso: string | null | undefined): string {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return PRODUCE_DASH;
  return `${Number(iso.slice(8, 10))} ${monthName('produce.month', Number(iso.slice(5, 7)))} ${iso.slice(0, 4)}`;
}

// ---------------------------------------------------------------------------
// Errors (mobile api/errors.ts adminErrorKey)
// ---------------------------------------------------------------------------

interface ProblemLike {
  problem?: { code?: unknown; status?: unknown; meta?: Record<string, unknown> | null | undefined } | undefined;
  status?: unknown;
}

/** The HTTP status and problem code of a failed call, when it has them. */
export function problemOf(err: unknown): { status: number | undefined; code: string | undefined } {
  const e = err as ProblemLike | null;
  const status = e?.problem?.status;
  const code = e?.problem?.code;
  return { status: typeof status === 'number' ? status : undefined, code: typeof code === 'string' ? code : undefined };
}

/** The words for a failed call: the server's reason, else its code, else network, else generic. */
export function produceErrorText(err: unknown): string {
  const e = err as ProblemLike | null;
  const reason = e?.problem?.meta?.['reason'];
  const { code } = problemOf(err);
  for (const key of [`admin.error.reason.${String(reason)}`, `admin.error.${String(code)}`]) {
    if (isProduceStringKey(key)) return pt(key);
  }
  return pt(code === undefined && e?.status === 0 ? 'admin.error.network' : 'admin.error.generic');
}
