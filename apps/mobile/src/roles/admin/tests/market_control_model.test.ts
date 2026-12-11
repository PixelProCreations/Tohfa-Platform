/**
 * BR-252: market open/close is one effective state shared by the admin card,
 * the customer card and checkout; schedules are IST wall-clock, compared in UTC.
 *
 * Pure helpers behind the Super Admin "Market Control" card and the schedule
 * screen (api/marketControlModel.ts). Render tests cannot run in this
 * environment, so every decision the card makes lives here.
 */
import { describe, expect, it } from 'vitest';
import {
  closeReasonError,
  fanOutFeedbackMessage,
  istDateLabel,
  istTimeLabel,
  scheduleRowText,
  groupUpcomingSchedules,
  istDateChoices,
  istTimeChoices,
  istWallClockToUtcMs,
  marketToggleAction,
  nextOccurrenceMs,
  runFanOut,
  scheduleDateTimeError,
  scheduleWhenLabel,
  summarizeFanOut,
  summarizeMarketStatus,
  type MarketScheduleLike,
} from '../api/marketControlModel';
import { t } from '../i18n';

function sched(over: Partial<MarketScheduleLike> & { id: string; warehouseId: string }): MarketScheduleLike {
  return {
    mode: 'OPEN',
    scheduleDate: '2026-12-10',
    scheduleTime: '06:00',
    repeatRule: 'ONE_TIME',
    isActive: true,
    notes: null,
    ...over,
  };
}

// 2026-12-08 12:00 IST
const NOW = new Date('2026-12-08T06:30:00Z');

describe('BR-252: overall market status across warehouses', () => {
  it('BR-252: all effective-open is OPEN, all closed is CLOSED, mixed is PARTIAL, none is NONE', () => {
    expect(summarizeMarketStatus([{ isMarketOpen: true }, { isMarketOpen: true }])).toBe('OPEN');
    expect(summarizeMarketStatus([{ isMarketOpen: false }, { isMarketOpen: false }])).toBe('CLOSED');
    expect(summarizeMarketStatus([{ isMarketOpen: true }, { isMarketOpen: false }])).toBe('PARTIAL');
    expect(summarizeMarketStatus([])).toBe('NONE');
  });

  it('BR-252: the button closes while any warehouse is open and opens only when all are closed', () => {
    expect(marketToggleAction('OPEN')).toBe('CLOSE');
    expect(marketToggleAction('PARTIAL')).toBe('CLOSE');
    expect(marketToggleAction('CLOSED')).toBe('OPEN');
    expect(marketToggleAction('NONE')).toBeNull();
  });
});

describe('BR-252: IST wall-clock schedules compared in UTC', () => {
  it('BR-252: 09 Dec 00:15 IST is 2026-12-08T18:45:00Z', () => {
    expect(istWallClockToUtcMs('2026-12-09', '00:15')).toBe(Date.parse('2026-12-08T18:45:00Z'));
    expect(istWallClockToUtcMs('nope', '00:15')).toBeNull();
    expect(istWallClockToUtcMs('2026-12-09', '25:00')).toBeNull();
  });

  it('BR-252: the label of an instant across the UTC/IST date boundary is the IST day and time', () => {
    expect(scheduleWhenLabel(Date.parse('2026-12-08T18:45:00Z'))).toBe(
      t('marketControl.schedule.when', {
        day: t('datetime.day', { day: 9, month: t('datetime.month.12'), year: 2026 }),
        time: t('datetime.time', { hour: '12', minute: '15', period: t('datetime.am') }),
      }),
    );
  });

  it('BR-252: ONE_TIME / CUSTOM occur once, only in the future', () => {
    const future = sched({ id: 'a', warehouseId: 'w1', scheduleDate: '2026-12-08', scheduleTime: '12:30' });
    expect(nextOccurrenceMs(future, NOW)).toBe(Date.parse('2026-12-08T07:00:00Z'));
    const past = sched({ id: 'b', warehouseId: 'w1', scheduleDate: '2026-12-08', scheduleTime: '11:30' });
    expect(nextOccurrenceMs(past, NOW)).toBeNull();
    expect(nextOccurrenceMs({ ...past, repeatRule: 'CUSTOM' }, NOW)).toBeNull();
  });

  it('BR-252: DAILY / WEEKLY / MONTHLY roll forward from their start date', () => {
    const daily = sched({ id: 'd', warehouseId: 'w1', scheduleDate: '2026-12-01', scheduleTime: '06:00', repeatRule: 'DAILY' });
    // 06:00 IST today has passed (it is 12:00 IST), so tomorrow 06:00 IST = 2026-12-09T00:30Z.
    expect(nextOccurrenceMs(daily, NOW)).toBe(Date.parse('2026-12-09T00:30:00Z'));
    // 2026-12-01 is a Tuesday; the next Tuesday after 8 Dec (also a Tuesday, passed) is 15 Dec.
    const weekly = { ...daily, repeatRule: 'WEEKLY' as const };
    expect(nextOccurrenceMs(weekly, NOW)).toBe(Date.parse('2026-12-15T00:30:00Z'));
    const monthly = { ...daily, repeatRule: 'MONTHLY' as const };
    expect(nextOccurrenceMs(monthly, NOW)).toBe(Date.parse('2027-01-01T00:30:00Z'));
    // A recurring rule that starts in the future first fires on its start date.
    const later = { ...daily, scheduleDate: '2026-12-20' };
    expect(nextOccurrenceMs(later, NOW)).toBe(Date.parse('2026-12-20T00:30:00Z'));
  });
});

describe('BR-252: upcoming schedules grouped across warehouses', () => {
  it('BR-252: identical schedules on every warehouse are one row; inactive and fired ones are dropped; sorted by next occurrence', () => {
    const rows: MarketScheduleLike[] = [
      sched({ id: 'c1', warehouseId: 'w1', mode: 'CLOSE', scheduleDate: '2026-12-09', scheduleTime: '20:00' }),
      sched({ id: 'c2', warehouseId: 'w2', mode: 'CLOSE', scheduleDate: '2026-12-09', scheduleTime: '20:00' }),
      sched({ id: 'o1', warehouseId: 'w1', mode: 'OPEN', scheduleDate: '2026-12-09', scheduleTime: '06:00' }),
      sched({ id: 'o2', warehouseId: 'w2', mode: 'OPEN', scheduleDate: '2026-12-09', scheduleTime: '06:00' }),
      sched({ id: 'off', warehouseId: 'w1', mode: 'OPEN', scheduleDate: '2026-12-12', isActive: false }),
      sched({ id: 'fired', warehouseId: 'w1', mode: 'OPEN', scheduleDate: '2026-12-01' }),
      sched({ id: 'r1', warehouseId: 'w1', mode: 'OPEN', scheduleDate: '2026-12-01', scheduleTime: '05:00', repeatRule: 'DAILY' }),
    ];
    const groups = groupUpcomingSchedules(rows, NOW);
    expect(groups.map((g) => g.members.map((m) => m.scheduleId))).toEqual([['r1'], ['o1', 'o2'], ['c1', 'c2']]);
    expect(groups[1]!.mode).toBe('OPEN');
    expect(groups[1]!.members).toEqual([
      { warehouseId: 'w1', scheduleId: 'o1' },
      { warehouseId: 'w2', scheduleId: 'o2' },
    ]);
    expect(groups[0]!.nextAtMs).toBe(Date.parse('2026-12-08T23:30:00Z'));
    expect(groups[0]!.repeatRule).toBe('DAILY');
  });

  it('BR-252: a row reads "Market opens" / "Market closes" with its IST time and repeat', () => {
    const at = Date.parse('2026-12-08T18:45:00Z');
    expect(scheduleRowText({ mode: 'OPEN', nextAtMs: at, repeatRule: 'DAILY' })).toEqual({
      title: t('marketControl.schedule.opens'),
      when: t('marketControl.schedule.whenRepeat', { when: scheduleWhenLabel(at), repeat: t('saSchedule.repeat.daily') }),
    });
    expect(scheduleRowText({ mode: 'CLOSE', nextAtMs: at, repeatRule: 'ONE_TIME' }).title).toBe(t('marketControl.schedule.closes'));
  });

  it('BR-252: any IST date / time value has a label, even outside the picker range', () => {
    expect(istDateLabel('2027-03-31')).toBe(t('datetime.day', { day: 31, month: t('datetime.month.3'), year: 2027 }));
    expect(istTimeLabel('20:30')).toBe(t('datetime.time', { hour: '08', minute: '30', period: t('datetime.pm') }));
    expect(istDateLabel('')).toBe('');
    expect(istTimeLabel('')).toBe('');
  });

  it('BR-252: no upcoming schedules is an empty list', () => {
    expect(groupUpcomingSchedules([], NOW)).toEqual([]);
  });
});

describe('BR-252: schedule form validation', () => {
  it('BR-252: a One Time schedule must be in the future (IST)', () => {
    expect(scheduleDateTimeError('', '06:00', 'ONE_TIME', NOW)).toBe('MISSING');
    expect(scheduleDateTimeError('2026-12-08', '', 'ONE_TIME', NOW)).toBe('MISSING');
    expect(scheduleDateTimeError('2026-12-08', '11:00', 'ONE_TIME', NOW)).toBe('PAST');
    expect(scheduleDateTimeError('2026-12-08', '12:00', 'ONE_TIME', NOW)).toBe('PAST');
    expect(scheduleDateTimeError('2026-12-08', '11:00', 'CUSTOM', NOW)).toBe('PAST');
    expect(scheduleDateTimeError('2026-12-08', '13:00', 'ONE_TIME', NOW)).toBeNull();
    // A recurring schedule may start today at a passed time: it fires next on the following day.
    expect(scheduleDateTimeError('2026-12-08', '11:00', 'DAILY', NOW)).toBeNull();
  });

  it('BR-252: the pickers carry ISO IST values and show formatted labels', () => {
    // 2026-12-08T20:00Z is already 9 Dec in IST: the first choice is 9 Dec.
    const dates = istDateChoices(new Date('2026-12-08T20:00:00Z'), 7);
    expect(dates.length).toBe(7);
    expect(dates[0]!.value).toBe('2026-12-09');
    expect(dates[6]!.value).toBe('2026-12-15');
    expect(dates[0]!.label).toBe(t('datetime.day', { day: 9, month: t('datetime.month.12'), year: 2026 }));
    const times = istTimeChoices();
    expect(times[0]).toEqual({ value: '06:00', label: t('datetime.time', { hour: '06', minute: '00', period: t('datetime.am') }) });
    expect(times.at(-1)!.value).toBe('22:00');
    expect(times.length).toBe(17);
  });

  it('BR-252: closing needs a reason of 3 to 500 characters after trimming', () => {
    expect(closeReasonError('')).toBe('TOO_SHORT');
    expect(closeReasonError('  ab  ')).toBe('TOO_SHORT');
    expect(closeReasonError('abc')).toBeNull();
    expect(closeReasonError('x'.repeat(500))).toBeNull();
    expect(closeReasonError('x'.repeat(501))).toBe('TOO_LONG');
  });
});

describe('BR-252: fan-out over every warehouse', () => {
  it('BR-252: summarizes all, partial and no success', () => {
    const ok: PromiseSettledResult<unknown> = { status: 'fulfilled', value: 1 };
    const err = new Error('boom');
    const bad: PromiseSettledResult<unknown> = { status: 'rejected', reason: err };
    expect(summarizeFanOut(['w1', 'w2'], [ok, ok])).toEqual({
      outcome: 'ALL',
      total: 2,
      succeeded: 2,
      failedWarehouseIds: [],
      firstError: undefined,
    });
    expect(summarizeFanOut(['w1', 'w2'], [ok, bad])).toEqual({
      outcome: 'PARTIAL',
      total: 2,
      succeeded: 1,
      failedWarehouseIds: ['w2'],
      firstError: err,
    });
    expect(summarizeFanOut(['w1'], [bad]).outcome).toBe('NONE');
    expect(summarizeFanOut([], []).outcome).toBe('NONE');
    expect(fanOutFeedbackMessage(summarizeFanOut(['w1', 'w2'], [ok, bad]))).toBe(
      t('marketControl.feedback.partial', { succeeded: 1, total: 2 }),
    );
    expect(fanOutFeedbackMessage(summarizeFanOut(['w1', 'w2'], [ok, ok]))).toBe(
      t('marketControl.feedback.allWarehouses', { total: 2 }),
    );
  });

  it('BR-252: runFanOut calls once per warehouse and never rejects on a partial failure', async () => {
    const seen: string[] = [];
    const summary = await runFanOut(['w1', 'w2', 'w3'], async (id) => {
      seen.push(id);
      if (id === 'w2') throw new Error('nope');
      return id;
    });
    expect(seen).toEqual(['w1', 'w2', 'w3']);
    expect(summary.outcome).toBe('PARTIAL');
    expect(summary.failedWarehouseIds).toEqual(['w2']);
  });
});
