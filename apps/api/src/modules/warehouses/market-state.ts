/**
 * BR-252: the single answer to "is this warehouse's retail market open right now,
 * and when does that next change?".
 *
 * Why this exists: the market used to be "open" iff `warehouses.is_market_open`
 * was true, and schedules only took effect when the `market-schedule-executor`
 * job flipped that flag. The job needs Redis/BullMQ and runs once a minute, so a
 * customer could be told "market closes at 18:00" and still check out at 18:00:40
 * (or for hours, if the worker is down). Instead, the effective state is computed
 * here from the manual flag PLUS the schedules, and EVERY reader uses it: the
 * cart/checkout gate, the admin status read, the customer status card, and the
 * job itself (which now only persists what this function already says). They
 * cannot disagree because there is only one function.
 *
 * Precedence: the most recent event wins. An event is either the last manual (or
 * job-applied) status change (`statusUpdatedAt`) or a schedule occurrence. A
 * schedule occurrence counts only if it is after BOTH the last status change and
 * the moment the schedule itself was last saved — so saving a DAILY schedule at
 * 10:00 whose time is 08:00 does not retroactively close the market today, and
 * an admin pressing "Open market" after a scheduled close overrides it until the
 * next scheduled occurrence.
 *
 * Time: schedules are entered as an IST (Asia/Kolkata) wall-clock date + time;
 * every comparison here is on UTC instants. India has had no DST since 1945, so
 * IST is a fixed +05:30 offset and a constant is exact (and avoids depending on
 * the server's ICU timezone data).
 *
 * Pure: no database, no clock. Callers pass `now`.
 */

export type MarketMode = 'OPEN' | 'CLOSE';
export type MarketRepeatRule = 'ONE_TIME' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'CUSTOM';

export interface MarketScheduleRule {
  mode: MarketMode;
  /** IST calendar date, YYYY-MM-DD. */
  scheduleDate: string;
  /** IST wall-clock time, HH:MM (24h). */
  scheduleTime: string;
  repeatRule: MarketRepeatRule;
  isActive: boolean;
  /** When the schedule row was last saved (created or patched). */
  savedAt: Date;
}

export interface MarketFlag {
  isMarketOpen: boolean;
  /** `warehouses.market_status_updated_at`; null if the status was never set. */
  statusUpdatedAt: Date | null;
}

export interface EffectiveMarketState {
  isOpen: boolean;
  /** The next instant at which `isOpen` flips, or null if nothing is scheduled to flip it. */
  nextChangeAt: Date | null;
  nextChangeAction: MarketMode | null;
  /** What decided `isOpen`: the flag, or a schedule occurrence newer than the flag. */
  source: 'MANUAL' | 'SCHEDULE';
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * How far to look for a recurring occurrence. 62 days covers the worst MONTHLY
 * case (a rule on the 31st, from 31 Jan to 31 Mar = 59 days).
 */
const SEARCH_DAYS = 62;

/** The UTC instant of an IST wall-clock date + time. */
export function istWallClockToUtc(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - IST_OFFSET_MS);
}

/** The IST calendar date (YYYY-MM-DD) that `instant` falls on. */
export function istDateOf(instant: Date): string {
  return new Date(instant.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + days * DAY_MS).toISOString().slice(0, 10);
}

function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** Does `rule` fire on IST calendar day `date`? */
function occursOn(rule: MarketScheduleRule, date: string): boolean {
  if (date < rule.scheduleDate) return false;
  switch (rule.repeatRule) {
    case 'ONE_TIME':
    case 'CUSTOM':
      // CUSTOM has no recurrence definition in the schema yet; the job has always
      // treated it as "on scheduleDate only", so it is a one-off here too.
      return date === rule.scheduleDate;
    case 'DAILY':
      return true;
    case 'WEEKLY':
      return weekday(date) === weekday(rule.scheduleDate);
    case 'MONTHLY':
      return date.slice(8, 10) === rule.scheduleDate.slice(8, 10);
  }
}

/** The latest occurrence of `rule` at or before `now`, or null. */
export function lastOccurrenceAtOrBefore(rule: MarketScheduleRule, now: Date): Date | null {
  const today = istDateOf(now);
  for (let i = 0; i <= SEARCH_DAYS; i += 1) {
    const day = addDays(today, -i);
    if (day < rule.scheduleDate) return null;
    if (!occursOn(rule, day)) continue;
    const at = istWallClockToUtc(day, rule.scheduleTime);
    if (at.getTime() <= now.getTime()) return at;
  }
  return null;
}

/** The earliest occurrence of `rule` strictly after `now`, or null. */
export function nextOccurrenceAfter(rule: MarketScheduleRule, now: Date): Date | null {
  const today = istDateOf(now);
  const start = rule.scheduleDate > today ? rule.scheduleDate : today;
  for (let i = 0; i <= SEARCH_DAYS; i += 1) {
    const day = addDays(start, i);
    if (!occursOn(rule, day)) continue;
    const at = istWallClockToUtc(day, rule.scheduleTime);
    if (at.getTime() > now.getTime()) return at;
  }
  return null;
}

/** Ties at the same instant resolve to CLOSE: refusing a sale is the safe side. */
function modeRank(mode: MarketMode): number {
  return mode === 'CLOSE' ? 1 : 0;
}

export function resolveMarketState(
  flag: MarketFlag,
  schedules: readonly MarketScheduleRule[],
  now: Date,
): EffectiveMarketState {
  const active = schedules.filter((s) => s.isActive);
  const flagAt = flag.statusUpdatedAt?.getTime() ?? Number.NEGATIVE_INFINITY;

  let latest: { at: number; mode: MarketMode } | null = null;
  for (const s of active) {
    const occ = lastOccurrenceAtOrBefore(s, now);
    if (occ === null) continue;
    const at = occ.getTime();
    if (at <= flagAt || at <= s.savedAt.getTime()) continue;
    if (latest === null || at > latest.at || (at === latest.at && modeRank(s.mode) > modeRank(latest.mode))) {
      latest = { at, mode: s.mode };
    }
  }

  const isOpen = latest === null ? flag.isMarketOpen : latest.mode === 'OPEN';
  const flipMode: MarketMode = isOpen ? 'CLOSE' : 'OPEN';

  let next: number | null = null;
  for (const s of active) {
    if (s.mode !== flipMode) continue;
    const occ = nextOccurrenceAfter(s, now);
    if (occ !== null && (next === null || occ.getTime() < next)) next = occ.getTime();
  }

  return {
    isOpen,
    nextChangeAt: next === null ? null : new Date(next),
    nextChangeAction: next === null ? null : flipMode,
    source: latest === null ? 'MANUAL' : 'SCHEDULE',
  };
}

/**
 * Several warehouses seen as one market (the customer has no cart warehouse and
 * no preferred warehouse). The market is closed only if EVERY warehouse is
 * closed. Next change: when all are closed, the earliest reopening; when some are
 * open, the latest scheduled close among the open ones, and only if every open
 * one has one. That last case ignores a closed warehouse reopening in between —
 * exact when the warehouses share a schedule (how the Super Admin card creates
 * them), an approximation otherwise.
 */
export function combineMarketStates(states: readonly EffectiveMarketState[]): EffectiveMarketState {
  if (states.length === 0) {
    return { isOpen: false, nextChangeAt: null, nextChangeAction: null, source: 'MANUAL' };
  }
  const open = states.filter((s) => s.isOpen);
  const source = states.some((s) => s.source === 'SCHEDULE') ? 'SCHEDULE' : 'MANUAL';
  if (open.length === 0) {
    const reopen = states
      .map((s) => s.nextChangeAt?.getTime())
      .filter((v): v is number => v !== undefined)
      .sort((a, b) => a - b)[0];
    return reopen === undefined
      ? { isOpen: false, nextChangeAt: null, nextChangeAction: null, source }
      : { isOpen: false, nextChangeAt: new Date(reopen), nextChangeAction: 'OPEN', source };
  }
  if (open.some((s) => s.nextChangeAt === null)) {
    return { isOpen: true, nextChangeAt: null, nextChangeAction: null, source };
  }
  const lastClose = Math.max(...open.map((s) => s.nextChangeAt!.getTime()));
  return { isOpen: true, nextChangeAt: new Date(lastClose), nextChangeAction: 'CLOSE', source };
}

export type MarketMessageKey =
  | 'MARKET_OPEN'
  | 'MARKET_CLOSED'
  | 'MARKET_CLOSING_SCHEDULED'
  | 'MARKET_REOPENING_SCHEDULED';

/** A reason-free key the customer app translates; never the admin's free-text reason. */
export function marketMessageKey(state: EffectiveMarketState): MarketMessageKey {
  if (state.isOpen) return state.nextChangeAction === 'CLOSE' ? 'MARKET_CLOSING_SCHEDULED' : 'MARKET_OPEN';
  return state.nextChangeAction === 'OPEN' ? 'MARKET_REOPENING_SCHEDULED' : 'MARKET_CLOSED';
}
