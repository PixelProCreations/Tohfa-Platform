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

/** The export file's name; stamped with the time by shareCsvFile so a second export never overwrites the first. */
export const PRODUCE_EXPORT_FILE_NAME = 'crop-records.csv';

/** Machine-readable column names of the crop records export (a data format, not UI copy). */
export const PRODUCE_EXPORT_COLUMNS = [
  'record_id',
  'farmer_id',
  'zone',
  'plot',
  'crop',
  'variety',
  'status',
  'planted_on',
  'expected_harvest_on',
  'expected_yield_kg',
  'actual_harvest_on',
  'actual_yield_kg',
] as const;

/**
 * One CSV cell: quoted when it holds a comma, quote or line break (RFC 4180), and
 * prefixed with an apostrophe when a spreadsheet would read it as a formula.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text) && typeof value === 'string') text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The crop records as CSV. Farmer phone numbers are not on the DTO and so cannot leak into the file. */
export function produceRecordsToCsv(items: readonly ProduceRecordSummaryDto[]): string {
  const lines = [PRODUCE_EXPORT_COLUMNS.join(',')];
  for (const r of items) {
    lines.push(
      [
        r.id,
        r.farmer.tohfaFarmerId,
        r.zone?.name ?? null,
        r.plot.name,
        r.crop.name,
        r.variety,
        r.status,
        r.plantedOn,
        r.expectedHarvestOn,
        r.expectedYieldKg,
        r.actualHarvestOn,
        r.actualYieldKg,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

/** Walks every cursor page (the export is the whole matching set, not the page on screen). */
export async function fetchAllProduceRecords(
  fetchPage: (cursor: string | undefined) => Promise<{
    items: ProduceRecordSummaryDto[];
    page: { nextCursor: string | null; hasMore: boolean };
  }>,
): Promise<ProduceRecordSummaryDto[]> {
  const all: ProduceRecordSummaryDto[] = [];
  let cursor: string | undefined;
  do {
    const res = await fetchPage(cursor);
    all.push(...res.items);
    cursor = res.page.hasMore && res.page.nextCursor ? res.page.nextCursor : undefined;
  } while (cursor !== undefined);
  return all;
}
