/**
 * Market Control (BR-296) decisions, ported from the Super Admin mobile app (origin/Dev: api/marketControl.ts,
 * api/marketControlModel.ts): ONE global control over every active warehouse. Dates and times are IST wall-clock
 * values; the fixed +05:30 offset is exact because India has no daylight saving.
 */
import { formatAdminDay, formatAdminTime } from '../../notifications/notifications.logic';
import { todayInIndia } from '../../pricing/pricing-mappers.logic';
import { mct, type MarketControlStringKey } from './market-control.strings';

/** Gates every market-control route server-side (Super Admin and TOHFA Admin). */
export const MARKET_MANAGE = 'market.schedule.manage';

export type MarketRepeatRule = 'ONE_TIME' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';
export type MarketMode = 'OPEN' | 'CLOSE';

export interface MarketStatusDto {
  warehouseId: string;
  isMarketOpen: boolean;
  marketOpenTime: string | null;
  marketCloseTime: string | null;
  reason: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
  /** UTC ISO instant of the next scheduled change, or null. */
  nextChangeAt: string | null;
  nextChangeAction: MarketMode | null;
}

export interface MarketScheduleDto {
  id: string;
  warehouseId: string;
  mode: MarketMode;
  /** IST calendar date, 'YYYY-MM-DD'. */
  scheduleDate: string;
  /** IST wall-clock time, 'HH:MM' 24h. */
  scheduleTime: string;
  repeatRule: MarketRepeatRule;
  isActive: boolean;
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SetMarketStatusBody {
  isMarketOpen: boolean;
  /** Required (trimmed 3..500 chars) when closing; optional when opening. */
  reason?: string | undefined;
}

export interface CreateMarketScheduleBody {
  mode: MarketMode;
  scheduleDate: string;
  scheduleTime: string;
  repeatRule: MarketRepeatRule;
  notes?: string | undefined;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 62 days covers the worst MONTHLY gap (31 Jan -> 31 Mar), as on the server. */
const SEARCH_DAYS = 62;

/**
 * Close reason length, mirrored from the API's request schema
 * (MarketStatusUpdateRequest.reason) so the form can say so before the server
 * answers 422. The server stays the authority.
 */
export const MARKET_CLOSE_REASON_MIN = 3;
export const MARKET_CLOSE_REASON_MAX = 500;

// ─── Overall status ───────────────────────────────────────────────────────────

export type MarketOverallStatus = 'OPEN' | 'CLOSED' | 'PARTIAL' | 'NONE';

export function summarizeMarketStatus(statuses: readonly { isMarketOpen: boolean }[]): MarketOverallStatus {
  if (statuses.length === 0) return 'NONE';
  const open = statuses.filter((s) => s.isMarketOpen).length;
  if (open === statuses.length) return 'OPEN';
  if (open === 0) return 'CLOSED';
  return 'PARTIAL';
}

/** Close while any warehouse is open; Open only when every one is closed; nothing with no warehouses. */
export function marketToggleAction(status: MarketOverallStatus): MarketMode | null {
  if (status === 'NONE') return null;
  return status === 'CLOSED' ? 'OPEN' : 'CLOSE';
}

export const MARKET_STATUS_LABEL_KEY: Record<Exclude<MarketOverallStatus, 'NONE'>, MarketControlStringKey> = {
  OPEN: 'marketControl.status.open',
  CLOSED: 'marketControl.status.closed',
  PARTIAL: 'marketControl.status.partial',
};

// ─── IST wall clock ───────────────────────────────────────────────────────────

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^(\d{2}):(\d{2})$/;

/** The UTC epoch ms of an IST wall-clock date ('YYYY-MM-DD') + time ('HH:MM'), or null when malformed. */
export function istWallClockToUtcMs(date: string, time: string): number | null {
  const d = DATE_RE.exec(date);
  const tm = TIME_RE.exec(time);
  if (!d || !tm) return null;
  const [y, m, day, hh, mm] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(tm[1]), Number(tm[2])];
  if (m < 1 || m > 12 || day < 1 || day > 31 || hh > 23 || mm > 59) return null;
  return Date.UTC(y, m - 1, day, hh, mm) - IST_OFFSET_MS;
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export interface MarketScheduleLike {
  id: string;
  warehouseId: string;
  mode: MarketMode;
  scheduleDate: string;
  scheduleTime: string;
  repeatRule: MarketRepeatRule;
  isActive: boolean;
  notes: string | null;
}

type Rule = Pick<MarketScheduleLike, 'scheduleDate' | 'scheduleTime' | 'repeatRule'>;

function occursOn(rule: Rule, date: string): boolean {
  if (date < rule.scheduleDate) return false;
  switch (rule.repeatRule) {
    case 'ONE_TIME':
    case 'CUSTOM':
      return date === rule.scheduleDate;
    case 'DAILY':
      return true;
    case 'WEEKLY':
      return weekday(date) === weekday(rule.scheduleDate);
    case 'MONTHLY':
      return date.slice(8, 10) === rule.scheduleDate.slice(8, 10);
  }
}

/** The earliest occurrence of `rule` strictly after `now` (UTC epoch ms), or null. Ignores isActive. */
export function nextOccurrenceMs(rule: Rule, now: Date): number | null {
  if (istWallClockToUtcMs(rule.scheduleDate, rule.scheduleTime) === null) return null;
  const today = todayInIndia(now);
  const start = rule.scheduleDate > today ? rule.scheduleDate : today;
  for (let i = 0; i <= SEARCH_DAYS; i += 1) {
    const day = addDays(start, i);
    if (!occursOn(rule, day)) continue;
    const at = istWallClockToUtcMs(day, rule.scheduleTime);
    if (at !== null && at > now.getTime()) return at;
  }
  return null;
}

/** "9 Dec 2026 at 12:15 AM", in IST. */
export function scheduleWhenLabel(epochMs: number): string {
  const at = new Date(epochMs).toISOString();
  return mct('marketControl.schedule.when', { day: formatAdminDay(at), time: formatAdminTime(at) });
}

export const REPEAT_LABEL_KEY: Record<MarketRepeatRule, MarketControlStringKey> = {
  ONE_TIME: 'saSchedule.repeat.oneTime',
  DAILY: 'saSchedule.repeat.daily',
  WEEKLY: 'saSchedule.repeat.weekly',
  MONTHLY: 'saSchedule.repeat.monthly',
  CUSTOM: 'saSchedule.repeat.custom',
};

// ─── Upcoming list ────────────────────────────────────────────────────────────

export interface ScheduleGroupMember {
  warehouseId: string;
  scheduleId: string;
}

/** One row of "Upcoming Schedule": the same schedule on one or more warehouses. */
export interface UpcomingScheduleGroup {
  key: string;
  mode: MarketMode;
  scheduleDate: string;
  scheduleTime: string;
  repeatRule: MarketRepeatRule;
  notes: string | null;
  nextAtMs: number;
  members: ScheduleGroupMember[];
}

/**
 * Active schedules that will still fire, grouped by (mode, date, time, repeat,
 * notes) across warehouses, sorted by next occurrence (then OPEN before CLOSE
 * for a stable order).
 */
export function groupUpcomingSchedules(rows: readonly MarketScheduleLike[], now: Date): UpcomingScheduleGroup[] {
  const groups = new Map<string, UpcomingScheduleGroup>();
  for (const row of rows) {
    if (!row.isActive) continue;
    const nextAtMs = nextOccurrenceMs(row, now);
    if (nextAtMs === null) continue;
    const notes = row.notes ?? null;
    const key = [row.mode, row.scheduleDate, row.scheduleTime, row.repeatRule, notes ?? ''].join('|');
    const existing = groups.get(key);
    const member = { warehouseId: row.warehouseId, scheduleId: row.id };
    if (existing) {
      existing.members.push(member);
    } else {
      groups.set(key, {
        key,
        mode: row.mode,
        scheduleDate: row.scheduleDate,
        scheduleTime: row.scheduleTime,
        repeatRule: row.repeatRule,
        notes,
        nextAtMs,
        members: [member],
      });
    }
  }
  return [...groups.values()].sort((a, b) => a.nextAtMs - b.nextAtMs || (a.mode === b.mode ? 0 : a.mode === 'OPEN' ? -1 : 1));
}

/** Title ("Market opens") and time line ("9 Dec 2026 at 06:00 AM · Daily") of one Upcoming row. */
export function scheduleRowText(group: Pick<UpcomingScheduleGroup, 'mode' | 'nextAtMs' | 'repeatRule'>): {
  title: string;
  when: string;
} {
  return {
    title: mct(group.mode === 'OPEN' ? 'marketControl.schedule.opens' : 'marketControl.schedule.closes'),
    when: mct('marketControl.schedule.whenRepeat', {
      when: scheduleWhenLabel(group.nextAtMs),
      repeat: mct(REPEAT_LABEL_KEY[group.repeatRule]),
    }),
  };
}

// ─── Form validation ──────────────────────────────────────────────────────────

export type ScheduleDateTimeError = 'MISSING' | 'PAST';

/**
 * A ONE_TIME / CUSTOM schedule must be strictly in the future (the server
 * answers 422 otherwise). A recurring one may start at a passed time today: it
 * simply fires next on its following occurrence.
 */
export function scheduleDateTimeError(
  date: string,
  time: string,
  repeat: MarketRepeatRule,
  now: Date,
): ScheduleDateTimeError | null {
  const at = istWallClockToUtcMs(date, time);
  if (at === null) return 'MISSING';
  if ((repeat === 'ONE_TIME' || repeat === 'CUSTOM') && at <= now.getTime()) return 'PAST';
  return null;
}

export type CloseReasonError = 'TOO_SHORT' | 'TOO_LONG';

export function closeReasonError(reason: string): CloseReasonError | null {
  const length = reason.trim().length;
  if (length < MARKET_CLOSE_REASON_MIN) return 'TOO_SHORT';
  if (length > MARKET_CLOSE_REASON_MAX) return 'TOO_LONG';
  return null;
}

export interface PickerChoice {
  /** What is sent: 'YYYY-MM-DD' (IST) or 'HH:MM' (IST 24h). */
  value: string;
  /** What is shown. */
  label: string;
}

/** The next `count` IST calendar days, today (IST) first. */
export function istDateChoices(now: Date, count: number): PickerChoice[] {
  const today = todayInIndia(now);
  return Array.from({ length: count }, (_, i) => {
    const value = addDays(today, i);
    // Noon IST of that day: formatAdminDay reads the IST day, never off by one.
    return { value, label: istDateLabel(value) };
  });
}

const FIRST_HOUR = 6;
const LAST_HOUR = 22;

/** Hourly slots, 06:00 to 22:00 IST. */
export function istTimeChoices(): PickerChoice[] {
  return Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => {
    const value = `${String(FIRST_HOUR + i).padStart(2, '0')}:00`;
    return { value, label: istTimeLabel(value) };
  });
}

/** "9 Dec 2026" for an IST 'YYYY-MM-DD' (any date, not only a picker choice), or '' when malformed. */
export function istDateLabel(date: string): string {
  const at = istWallClockToUtcMs(date, '12:00');
  return at === null ? '' : formatAdminDay(new Date(at).toISOString());
}

/** "08:30 PM" for an IST 'HH:MM', or '' when malformed. */
export function istTimeLabel(time: string): string {
  const at = istWallClockToUtcMs('2000-01-01', time);
  return at === null ? '' : formatAdminTime(new Date(at).toISOString());
}

// ─── Fan-out over warehouses ──────────────────────────────────────────────────

export type FanOutOutcome = 'ALL' | 'PARTIAL' | 'NONE';

export interface FanOutSummary {
  outcome: FanOutOutcome;
  total: number;
  succeeded: number;
  failedWarehouseIds: string[];
  /** The first rejection, for an error message; undefined when nothing failed. */
  firstError: unknown;
}

export function summarizeFanOut(
  warehouseIds: readonly string[],
  results: readonly PromiseSettledResult<unknown>[],
): FanOutSummary {
  const failedWarehouseIds: string[] = [];
  let firstError: unknown = undefined;
  results.forEach((r, i) => {
    if (r.status === 'rejected') {
      failedWarehouseIds.push(warehouseIds[i] ?? '');
      if (firstError === undefined) firstError = r.reason;
    }
  });
  const total = warehouseIds.length;
  const succeeded = total - failedWarehouseIds.length;
  const outcome: FanOutOutcome = total === 0 || succeeded === 0 ? 'NONE' : failedWarehouseIds.length === 0 ? 'ALL' : 'PARTIAL';
  return { outcome, total, succeeded, failedWarehouseIds, firstError };
}

/** The feedback line after a fan-out that did not fail outright. */
export function fanOutFeedbackMessage(summary: FanOutSummary): string {
  return summary.outcome === 'PARTIAL'
    ? mct('marketControl.feedback.partial', { succeeded: summary.succeeded, total: summary.total })
    : mct('marketControl.feedback.allWarehouses', { total: summary.total });
}

/** Calls `fn` once per warehouse in parallel; never rejects, the summary says what happened. */
export async function runFanOut<T>(
  warehouseIds: readonly string[],
  fn: (warehouseId: string) => Promise<T>,
): Promise<FanOutSummary> {
  const results = await Promise.allSettled(warehouseIds.map((id) => fn(id)));
  return summarizeFanOut(warehouseIds, results);
}

// ─── Requests ────────────────────────────────────────────────────────────────

export function marketUrl(warehouseId: string, resource: 'market-status' | 'market-schedules', scheduleId?: string): string {
  const base = `/v1/admin/warehouses/${encodeURIComponent(warehouseId)}/${resource}`;
  return scheduleId === undefined ? base : `${base}/${encodeURIComponent(scheduleId)}`;
}

/** Closing carries its reason; opening needs none. */
export function marketStatusBody(action: MarketMode, reason: string): SetMarketStatusBody {
  return action === 'OPEN' ? { isMarketOpen: true } : { isMarketOpen: false, reason: reason.trim() };
}

export interface MarketScheduleForm {
  mode: MarketMode;
  /** IST 'YYYY-MM-DD'; '' until picked. */
  date: string;
  /** IST 'HH:MM'; '' until picked. */
  time: string;
  repeat: MarketRepeatRule;
  notes: string;
}

export function scheduleBody(form: MarketScheduleForm): CreateMarketScheduleBody {
  const notes = form.notes.trim();
  return {
    mode: form.mode,
    scheduleDate: form.date,
    scheduleTime: form.time,
    repeatRule: form.repeat,
    ...(notes === '' ? {} : { notes }),
  };
}

export const REPEAT_OPTIONS: readonly MarketRepeatRule[] = ['ONE_TIME', 'DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM'];
