/** The date ranges of the Reports views, as IST calendar days (the server's day boundary). */
import { addDays, todayInIndia } from '../produce/produce.logic';
import type { ReportRange } from '../finance/finance-dates.logic';
import { rt } from './reports.strings';

export type { ReportRange };

export const REPORT_PRESETS = ['Today', 'Week', 'Month'] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

/** An IST day as such, or the IST day of an instant. */
type Day = string | Date;
const dayOf = (day: Day): string => (typeof day === 'string' ? day : todayInIndia(day));

/** Week is the last 7 days with today; Month runs from the 1st. */
export function presetRange(preset: ReportPreset, day: Day = new Date()): ReportRange {
  const today = dayOf(day);
  switch (preset) {
    case 'Today':
      return { from: today, to: today };
    case 'Week':
      return { from: addDays(today, -6), to: today };
    case 'Month':
      return { from: `${today.slice(0, 8)}01`, to: today };
  }
}

export const ANALYTICS_PERIODS = ['lastMonth', 'thisQuarter', 'financialYear'] as const;
export type AnalyticsPeriod = (typeof ANALYTICS_PERIODS)[number];

/** The year the Indian financial year (from 1 April) of `today` started in. */
function financialYearStart(today: string): number {
  const year = Number(today.slice(0, 4));
  return today.slice(5) >= '04-01' ? year : year - 1;
}

/** As mobile: "Last Month" is 30 days back and "This Quarter" 90, not calendar periods. */
export function analyticsRange(period: AnalyticsPeriod, day: Day = new Date()): ReportRange {
  const today = dayOf(day);
  switch (period) {
    case 'lastMonth':
      return { from: addDays(today, -30), to: today };
    case 'thisQuarter':
      return { from: addDays(today, -90), to: today };
    case 'financialYear':
      return { from: `${financialYearStart(today)}-04-01`, to: today };
  }
}

export function analyticsPeriodLabel(period: AnalyticsPeriod, day: Day = new Date()): string {
  if (period !== 'financialYear') return rt(`reports.web.period.${period}`);
  const start = financialYearStart(dayOf(day));
  return rt('reports.web.period.financialYear', { start, end: String((start + 1) % 100).padStart(2, '0') });
}
