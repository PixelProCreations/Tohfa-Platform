/**
 * BR-252: the one "is the market open now / when does it next change" function
 * shared by the cart/checkout gate, the admin status read, the customer status
 * card and the schedule job. Pure — no database.
 */
import { describe, expect, it } from 'vitest';
import {
  combineMarketStates,
  istDateOf,
  istWallClockToUtc,
  marketMessageKey,
  resolveMarketState,
  type MarketScheduleRule,
} from './market-state.js';

const at = (iso: string) => new Date(iso);
const longAgo = at('2026-01-01T00:00:00Z');

function rule(over: Partial<MarketScheduleRule>): MarketScheduleRule {
  return {
    mode: 'CLOSE',
    scheduleDate: '2026-12-08',
    scheduleTime: '18:00',
    repeatRule: 'ONE_TIME',
    isActive: true,
    savedAt: longAgo,
    ...over,
  };
}

describe('BR-252: effective market state', () => {
  it('BR-252a: open flag with no schedules is open with no next change', () => {
    const s = resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, [], at('2026-12-08T06:00:00Z'));
    expect(s).toEqual({ isOpen: true, nextChangeAt: null, nextChangeAction: null, source: 'MANUAL' });
    expect(marketMessageKey(s)).toBe('MARKET_OPEN');
  });

  it('BR-252a: closed flag with no schedules is closed with no next change', () => {
    const s = resolveMarketState({ isMarketOpen: false, statusUpdatedAt: longAgo }, [], at('2026-12-08T06:00:00Z'));
    expect(s.isOpen).toBe(false);
    expect(s.nextChangeAt).toBeNull();
    expect(marketMessageKey(s)).toBe('MARKET_CLOSED');
  });

  it('BR-252b: a future scheduled close keeps the market open and reports the close instant in UTC', () => {
    // 18:00 IST on 8 Dec = 12:30 UTC.
    const s = resolveMarketState(
      { isMarketOpen: true, statusUpdatedAt: null },
      [rule({ mode: 'CLOSE', scheduleDate: '2026-12-08', scheduleTime: '18:00' })],
      at('2026-12-08T12:29:00Z'),
    );
    expect(s.isOpen).toBe(true);
    expect(s.nextChangeAt?.toISOString()).toBe('2026-12-08T12:30:00.000Z');
    expect(s.nextChangeAction).toBe('CLOSE');
    expect(marketMessageKey(s)).toBe('MARKET_CLOSING_SCHEDULED');
  });

  it('BR-252c: the market is closed from the scheduled instant even before the job has run', () => {
    const s = resolveMarketState(
      { isMarketOpen: true, statusUpdatedAt: null },
      [rule({ mode: 'CLOSE', scheduleDate: '2026-12-08', scheduleTime: '18:00' })],
      at('2026-12-08T12:30:00Z'),
    );
    expect(s.isOpen).toBe(false);
    expect(s.source).toBe('SCHEDULE');
  });

  it('BR-252d: a scheduled open after a scheduled close reports the reopening, then opens at that instant', () => {
    const rules = [
      rule({ mode: 'CLOSE', scheduleDate: '2026-12-08', scheduleTime: '18:00' }),
      rule({ mode: 'OPEN', scheduleDate: '2026-12-09', scheduleTime: '06:00' }),
    ];
    const closed = resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, rules, at('2026-12-08T20:00:00Z'));
    expect(closed.isOpen).toBe(false);
    // 06:00 IST on 9 Dec = 00:30 UTC on 9 Dec.
    expect(closed.nextChangeAt?.toISOString()).toBe('2026-12-09T00:30:00.000Z');
    expect(closed.nextChangeAction).toBe('OPEN');
    expect(marketMessageKey(closed)).toBe('MARKET_REOPENING_SCHEDULED');

    const reopened = resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, rules, at('2026-12-09T00:30:00Z'));
    expect(reopened.isOpen).toBe(true);
    expect(reopened.nextChangeAt).toBeNull();
  });

  it('BR-252e: the IST date, not the UTC date, decides the day (UTC/IST boundary)', () => {
    // 00:15 IST on 9 Dec is 18:45 UTC on 8 Dec.
    expect(istWallClockToUtc('2026-12-09', '00:15').toISOString()).toBe('2026-12-08T18:45:00.000Z');
    expect(istDateOf(at('2026-12-08T18:45:00Z'))).toBe('2026-12-09');
    expect(istDateOf(at('2026-12-08T18:29:59Z'))).toBe('2026-12-08');

    const r = rule({ mode: 'CLOSE', scheduleDate: '2026-12-09', scheduleTime: '00:15' });
    const before = resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, [r], at('2026-12-08T18:44:00Z'));
    expect(before.isOpen).toBe(true);
    expect(before.nextChangeAt?.toISOString()).toBe('2026-12-08T18:45:00.000Z');
    const after = resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, [r], at('2026-12-08T18:45:00Z'));
    expect(after.isOpen).toBe(false);
  });

  it('BR-252f: a manual status change after a scheduled occurrence overrides it', () => {
    const r = rule({ mode: 'CLOSE', scheduleDate: '2026-12-08', scheduleTime: '18:00' });
    const s = resolveMarketState(
      { isMarketOpen: true, statusUpdatedAt: at('2026-12-08T13:00:00Z') },
      [r],
      at('2026-12-08T14:00:00Z'),
    );
    expect(s.isOpen).toBe(true);
    expect(s.source).toBe('MANUAL');
  });

  it('BR-252g: a recurring schedule saved after today\'s occurrence does not act retroactively', () => {
    const daily = rule({
      mode: 'CLOSE',
      scheduleDate: '2026-12-01',
      scheduleTime: '08:00',
      repeatRule: 'DAILY',
      savedAt: at('2026-12-08T05:00:00Z'), // 10:30 IST, after 08:00 IST
    });
    const s = resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, [daily], at('2026-12-08T06:00:00Z'));
    expect(s.isOpen).toBe(true);
    // Next: 08:00 IST tomorrow = 02:30 UTC on 9 Dec.
    expect(s.nextChangeAt?.toISOString()).toBe('2026-12-09T02:30:00.000Z');
  });

  it('BR-252h: inactive schedules are ignored; WEEKLY and MONTHLY recur on the start date weekday / day of month', () => {
    const inactive = rule({ isActive: false, scheduleTime: '00:01' });
    expect(resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, [inactive], at('2026-12-08T12:00:00Z')).isOpen).toBe(true);

    // 2026-12-01 is a Tuesday; next Tuesday after Wed 2 Dec is 8 Dec.
    const weekly = rule({ mode: 'CLOSE', scheduleDate: '2026-12-01', scheduleTime: '09:00', repeatRule: 'WEEKLY', savedAt: at('2026-12-02T00:00:00Z') });
    const w = resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, [weekly], at('2026-12-02T00:00:00Z'));
    expect(w.nextChangeAt?.toISOString()).toBe('2026-12-08T03:30:00.000Z');

    // Day 31 skips months without one: from 1 Feb the next is 31 Mar.
    const monthly = rule({ mode: 'CLOSE', scheduleDate: '2027-01-31', scheduleTime: '09:00', repeatRule: 'MONTHLY', savedAt: at('2027-02-01T00:00:00Z') });
    const m = resolveMarketState({ isMarketOpen: true, statusUpdatedAt: null }, [monthly], at('2027-02-01T00:00:00Z'));
    expect(m.nextChangeAt?.toISOString()).toBe('2027-03-31T03:30:00.000Z');
  });

  it('BR-252i: OPEN and CLOSE at the same instant resolve to CLOSE', () => {
    const s = resolveMarketState(
      { isMarketOpen: true, statusUpdatedAt: null },
      [rule({ mode: 'OPEN' }), rule({ mode: 'CLOSE' })],
      at('2026-12-08T13:00:00Z'),
    );
    expect(s.isOpen).toBe(false);
  });

  it('BR-252j: several warehouses are closed only if all are closed', () => {
    const open = { isOpen: true, nextChangeAt: null, nextChangeAction: null, source: 'MANUAL' } as const;
    const closed = {
      isOpen: false,
      nextChangeAt: at('2026-12-09T00:30:00Z'),
      nextChangeAction: 'OPEN',
      source: 'MANUAL',
    } as const;
    expect(combineMarketStates([open, closed]).isOpen).toBe(true);
    const allClosed = combineMarketStates([closed, { ...closed, nextChangeAt: at('2026-12-09T01:30:00Z') }]);
    expect(allClosed.isOpen).toBe(false);
    expect(allClosed.nextChangeAt?.toISOString()).toBe('2026-12-09T00:30:00.000Z');
    expect(allClosed.nextChangeAction).toBe('OPEN');

    const closing = { isOpen: true, nextChangeAt: at('2026-12-08T12:30:00Z'), nextChangeAction: 'CLOSE', source: 'MANUAL' } as const;
    const all = combineMarketStates([closing, { ...closing, nextChangeAt: at('2026-12-08T13:30:00Z') }]);
    expect(all.nextChangeAt?.toISOString()).toBe('2026-12-08T13:30:00.000Z');
    expect(combineMarketStates([closing, open]).nextChangeAt).toBeNull();
    expect(combineMarketStates([]).isOpen).toBe(false);
  });
});
