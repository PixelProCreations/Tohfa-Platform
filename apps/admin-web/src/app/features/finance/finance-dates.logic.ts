/** Report ranges as IST calendar days, the server's day boundary (mobile reportRanges.ts and ProfitLossScreen). */
import { addDays } from '../produce/produce.logic';

export { todayInIndia } from '../produce/produce.logic';

export interface ReportRange {
  from: string;
  to: string;
}

/** The last `days` days, today included. */
export function lastDays(today: string, days: number): ReportRange {
  return { from: addDays(today, 1 - days), to: today };
}

export const PROFIT_LOSS_PERIODS = ['thisMonth', 'lastMonth', 'thisQuarter', 'thisYear'] as const;
export type ProfitLossPeriod = (typeof PROFIT_LOSS_PERIODS)[number];

const monthStart = (day: string): string => `${day.slice(0, 8)}01`;

/** A calendar quarter and the calendar year (the owner's decision on mobile), both up to today. */
export function profitLossRange(period: ProfitLossPeriod, today: string): ReportRange {
  const year = today.slice(0, 4);
  switch (period) {
    case 'thisMonth':
      return { from: monthStart(today), to: today };
    case 'lastMonth': {
      const to = addDays(monthStart(today), -1);
      return { from: monthStart(to), to };
    }
    case 'thisQuarter': {
      const month = Number(today.slice(5, 7));
      const first = month - ((month - 1) % 3);
      return { from: `${year}-${String(first).padStart(2, '0')}-01`, to: today };
    }
    case 'thisYear':
      return { from: `${year}-01-01`, to: today };
  }
}
