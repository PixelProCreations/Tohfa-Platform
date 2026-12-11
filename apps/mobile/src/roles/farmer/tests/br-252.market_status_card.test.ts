/**
 * BR-252 (amended 2026-12-08: the card moved from the customer Home to the farmer dashboard).
 * The farmer dashboard shows the market closed / scheduled close-or-reopen state from
 * GET /farmers/me/market-status, with the date/time in IST. No reason text. Pure helpers,
 * plain Node (render tests cannot run in this package).
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { MarketStatus } from '../api/market';
import {
  MARKET_FLIP_REFETCH_BUFFER_MS,
  MARKET_FLIP_REFETCH_HORIZON_MS,
  MARKET_STATUS_POLL_MS,
  istMoment,
  marketStatusCard,
  msUntilMarketChange,
} from '../screens/dashboard/dashboardWidgets';
import { MARKET_STATUS_KEYS, marketCardText } from '../screens/dashboard/marketStatusText';
import { setLocale } from '../../../i18n/farmer';
import en from '../../../i18n/farmer.en.json';
import ta from '../../../i18n/farmer.ta.json';

const NOW = Date.parse('2026-12-08T10:00:00Z'); // 3:30 PM IST
const BOUNDARY = '2026-12-08T18:45:00Z'; // 9 Dec 2026, 12:15 AM IST

function status(over: Partial<MarketStatus>): MarketStatus {
  return { isOpen: true, nextChangeAt: null, nextChangeAction: null, messageKey: 'MARKET_OPEN', ...over };
}

function text(s: MarketStatus | null | undefined, now = NOW) {
  const model = marketStatusCard(s, now);
  return model === null ? null : { kind: model.kind, ...marketCardText(model) };
}

afterEach(() => setLocale('en'));

describe('BR-252 farmer market status card', () => {
  it('BR-252: open with no scheduled change shows no card', () => {
    expect(marketStatusCard(status({}), NOW)).toBeNull();
  });

  it('BR-252: no data (loading or error) shows no card', () => {
    expect(marketStatusCard(undefined, NOW)).toBeNull();
    expect(marketStatusCard(null, NOW)).toBeNull();
  });

  it('BR-252: open with a scheduled close shows a CLOSING card with the IST date and time', () => {
    const card = text(status({ nextChangeAt: BOUNDARY, nextChangeAction: 'CLOSE', messageKey: 'MARKET_CLOSING_SCHEDULED' }));
    expect(card?.kind).toBe('CLOSING');
    expect(card?.title).toBe('Market closes on 9 Dec 2026 at 12:15 AM');
    expect(card?.lines).toEqual([]);
    expect(card?.accessibilityLabel).toContain('9 Dec 2026');
  });

  it('BR-252: closed with a scheduled reopen shows a CLOSED card with the farmer note and the reopen line', () => {
    const card = text(
      status({ isOpen: false, nextChangeAt: BOUNDARY, nextChangeAction: 'OPEN', messageKey: 'MARKET_REOPENING_SCHEDULED' }),
    );
    expect(card?.kind).toBe('CLOSED');
    expect(card?.title).toBe('Market is closed');
    expect(card?.lines).toEqual([
      'Customers cannot place orders until the market reopens.',
      'Reopens on 9 Dec 2026 at 12:15 AM',
    ]);
    expect(card?.accessibilityLabel).toContain('Market is closed');
    expect(card?.accessibilityLabel).toContain('Reopens on 9 Dec 2026 at 12:15 AM');
  });

  it('BR-252: closed with no scheduled reopen shows a CLOSED card without a reopen line', () => {
    const card = text(status({ isOpen: false, messageKey: 'MARKET_CLOSED' }));
    expect(card?.kind).toBe('CLOSED');
    expect(card?.title).toBe('Market is closed');
    expect(card?.lines.some((l) => l.startsWith('Reopens'))).toBe(false);
  });

  it('BR-252: the client clock passing nextChangeAt flips the state before the refetch lands', () => {
    const at = Date.parse(BOUNDARY);
    const closing = status({ nextChangeAt: BOUNDARY, nextChangeAction: 'CLOSE' });
    expect(marketStatusCard(closing, at - 1)?.kind).toBe('CLOSING');
    expect(marketStatusCard(closing, at)).toEqual({ kind: 'CLOSED', reopenAt: null });

    const reopening = status({ isOpen: false, nextChangeAt: BOUNDARY, nextChangeAction: 'OPEN' });
    expect(marketStatusCard(reopening, at - 1)?.kind).toBe('CLOSED');
    expect(marketStatusCard(reopening, at)).toBeNull();
  });

  it('BR-252: an unparseable nextChangeAt is ignored, never shown', () => {
    const card = text(status({ isOpen: false, nextChangeAt: 'garbage', nextChangeAction: 'OPEN' }));
    expect(card?.kind).toBe('CLOSED');
    expect(card?.lines.some((l) => l.includes('NaN') || l.startsWith('Reopens'))).toBe(false);
    expect(marketStatusCard(status({ nextChangeAt: 'garbage', nextChangeAction: 'CLOSE' }), NOW)).toBeNull();
  });

  it('BR-252: UTC/IST boundary -- 2026-12-08T18:45:00Z is 9 Dec 2026, 12:15 AM IST', () => {
    expect(istMoment(Date.parse(BOUNDARY))).toEqual({ day: 9, monthIndex: 11, year: 2026, hour12: 12, minute: '15', pm: false });
    expect(istMoment(Date.parse('2026-12-08T06:30:00Z'))).toMatchObject({ hour12: 12, minute: '00', pm: true });
    expect(istMoment(Date.parse('2026-12-08T13:35:00Z'))).toMatchObject({ hour12: 7, minute: '05', pm: true });
  });

  it('BR-252: the card carries no reason text and no warehouse data', () => {
    const raw = {
      ...status({ isOpen: false, nextChangeAt: BOUNDARY, nextChangeAction: 'OPEN' }),
      reason: 'Flooding at Ooty hub',
      warehouseId: '11111111-1111-1111-1111-111111111111',
    } as MarketStatus;
    const card = JSON.stringify(text(raw));
    expect(card).not.toContain('Flooding');
    expect(card).not.toContain('11111111');
  });

  it('BR-252: renders Tamil text (including the month and time) in the ta locale', () => {
    setLocale('ta');
    const taMap = ta as Record<string, string>;
    const card = text(status({ isOpen: false, nextChangeAt: BOUNDARY, nextChangeAction: 'OPEN' }));
    expect(card?.title).toBe(taMap['farmer.dashboard.market.closedTitle']);
    expect(card?.title).not.toBe('Market is closed');
    const reopen = card?.lines[1] ?? '';
    expect(reopen).toContain(taMap['farmer.audits.monthShort.dec']);
    expect(reopen).toContain('முற்பகல் 12:15');
    expect(reopen).not.toContain('AM');
  });
});

describe('BR-252 farmer market status refetch scheduling', () => {
  it('BR-252: ms until nextChangeAt, null when none, past, or beyond the horizon', () => {
    const at = Date.parse(BOUNDARY);
    const s = status({ nextChangeAt: BOUNDARY, nextChangeAction: 'CLOSE' });
    expect(msUntilMarketChange(s, NOW)).toBe(at - NOW);
    expect(msUntilMarketChange(status({}), NOW)).toBeNull();
    expect(msUntilMarketChange(undefined, NOW)).toBeNull();
    expect(msUntilMarketChange(s, at + 1)).toBeNull();
    expect(msUntilMarketChange(s, at - MARKET_FLIP_REFETCH_HORIZON_MS - 1)).toBeNull();
    expect(msUntilMarketChange(s, at - MARKET_FLIP_REFETCH_HORIZON_MS)).toBe(MARKET_FLIP_REFETCH_HORIZON_MS);
    expect(msUntilMarketChange(status({ nextChangeAt: 'garbage', nextChangeAction: 'CLOSE' }), NOW)).toBeNull();
  });

  it('BR-252: the horizon is at most 24h (inside the setTimeout 32-bit limit); poll every 5 min; small flip buffer', () => {
    expect(MARKET_FLIP_REFETCH_HORIZON_MS).toBeLessThanOrEqual(24 * 60 * 60 * 1000);
    expect(MARKET_FLIP_REFETCH_HORIZON_MS).toBeLessThan(2 ** 31 - 1);
    expect(MARKET_STATUS_POLL_MS).toBe(5 * 60 * 1000);
    expect(MARKET_FLIP_REFETCH_BUFFER_MS).toBeLessThan(MARKET_STATUS_POLL_MS);
  });
});

describe('BR-252 farmer i18n', () => {
  it('BR-252: every market key exists in en and ta, and the Tamil differs from the English', () => {
    const enMap = en as Record<string, string>;
    const taMap = ta as Record<string, string>;
    expect(MARKET_STATUS_KEYS.length).toBeGreaterThan(0);
    for (const key of MARKET_STATUS_KEYS) {
      expect(enMap[key], `en ${key}`).toBeTruthy();
      expect(taMap[key], `ta ${key}`).toBeTruthy();
      expect(taMap[key], `ta ${key} differs`).not.toBe(enMap[key]);
      expect(/[஀-௿]/.test(taMap[key] ?? ''), `ta ${key} is Tamil script`).toBe(true);
    }
  });
});
