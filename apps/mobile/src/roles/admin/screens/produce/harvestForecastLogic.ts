/**
 * Pure decisions behind Harvest Forecast & Crop Insights
 * (./HarvestForecastInsightsScreen.tsx). No React, no react-native, so it is
 * covered in plain Node (tests/harvestForecastInsights_tabs.test.tsx).
 *
 * Forecast: crop records still to be harvested (PLANNED, GROWING) whose
 * `expectedHarvestOn` falls between today and the window's end. Expected
 * harvests are forecasts (BR-142): they are listed as "expected", never
 * counted as harvests.
 *
 * Insights: the server's exact per-status record counts, with each status's
 * share of the total.
 */
import type { ProduceStatusCounts } from '../../api/produceInsights';
import {
  PRODUCE_RECORD_STATUSES,
  type ProduceRecordStatus,
  type ProduceRecordSummaryDto,
} from '../../api/w5ProduceRecords';

export type ForecastWindow = 'next30' | 'next60' | 'next90' | 'all';
export const FORECAST_WINDOWS: readonly ForecastWindow[] = ['next30', 'next60', 'next90', 'all'];
const WINDOW_DAYS: Record<Exclude<ForecastWindow, 'all'>, number> = { next30: 30, next60: 60, next90: 90 };

/** Statuses that can still produce a harvest; sent to the server as the forecast list's filter. */
export const FORECAST_STATUSES: readonly ProduceRecordStatus[] = ['PLANNED', 'GROWING'];

/** Last day (inclusive, YYYY-MM-DD) inside the window, or null for no end. */
export function forecastWindowCutoff(todayIso: string, window: ForecastWindow): string | null {
  if (window === 'all') return null;
  const d = new Date(todayIso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + WINDOW_DAYS[window]);
  return d.toISOString().slice(0, 10);
}

export interface ForecastRow {
  id: string;
  cropName: string;
  variety: string | null;
  farmerName: string;
  zoneName: string | null;
  plotName: string;
  expectedHarvestOn: string;
  expectedYieldKg: number | null;
}

export interface HarvestForecast {
  rows: ForecastRow[];
  /** Sum of the rows' expected yields; null when no row carries one (shown as a dash, not "0 kg"). */
  totalExpectedYieldKg: number | null;
  cropTypeCount: number;
}

export function buildHarvestForecast(
  items: readonly ProduceRecordSummaryDto[],
  todayIso: string,
  window: ForecastWindow,
): HarvestForecast {
  const cutoff = forecastWindowCutoff(todayIso, window);
  const rows: ForecastRow[] = [];
  const cropIds = new Set<string>();
  for (const r of items) {
    const on = r.expectedHarvestOn;
    if (on === null || on < todayIso) continue;
    if (cutoff !== null && on > cutoff) continue;
    cropIds.add(r.crop.id);
    rows.push({
      id: r.id,
      cropName: r.crop.name,
      variety: r.variety,
      farmerName: r.farmer.name,
      zoneName: r.zone?.name ?? null,
      plotName: r.plot.name,
      expectedHarvestOn: on,
      expectedYieldKg: r.expectedYieldKg,
    });
  }
  rows.sort((a, b) =>
    a.expectedHarvestOn === b.expectedHarvestOn
      ? a.cropName.localeCompare(b.cropName)
      : a.expectedHarvestOn < b.expectedHarvestOn
        ? -1
        : 1,
  );
  const yields = rows.map((r) => r.expectedYieldKg).filter((y): y is number => y !== null);
  return {
    rows,
    totalExpectedYieldKg: yields.length === 0 ? null : yields.reduce((s, y) => s + y, 0),
    cropTypeCount: cropIds.size,
  };
}

export interface StatusInsightRow {
  status: ProduceRecordStatus;
  count: number;
  /** Whole-number percentage of the total; 0 when the total is 0. */
  sharePct: number;
}

export interface StatusInsights {
  total: number;
  rows: StatusInsightRow[];
}

export function buildStatusInsights(counts: ProduceStatusCounts): StatusInsights {
  const total = PRODUCE_RECORD_STATUSES.reduce((s, st) => s + counts[st], 0);
  return {
    total,
    rows: PRODUCE_RECORD_STATUSES.map((status) => ({
      status,
      count: counts[status],
      sharePct: total === 0 ? 0 : Math.round((counts[status] / total) * 100),
    })),
  };
}
