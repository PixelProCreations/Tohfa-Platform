/**
 * What the read-only views compute from the LOADED crop records, exactly as the Super Admin mobile screens do
 * (origin/Dev: ProduceCalendarView, ZoneCropBreakdownScreen, HarvestForecastInsightsScreen, CropHistoryRecordsScreen,
 * CropRecordDetailScreen). The server sends no aggregate, stage, season or category for a record, so those stay a dash
 * rather than an invented value.
 */
import {
  PRODUCE_DASH,
  addDays,
  formatActivityFieldLabel,
  formatActivityFieldValue,
  formatEventDuration,
  formatProduceDate,
} from './produce.logic';
import { pt } from './produce.strings';
import type {
  AdminDiaryEntryDetailDto,
  ProduceCalendarEventDto,
  ProduceFilters,
  ProduceRecordDetailDto,
  ProduceRecordStatus,
  ProduceRecordSummaryDto,
} from './produce.types';

export interface LabelValue {
  label: string;
  value: string;
}

// ── Shared filters (breakdown, forecast, history) ───────────────────────────

/** '' means All. */
export interface RecordFilterState {
  farmerId: string;
  zoneId: string;
  cropId: string;
}

export const ALL_FILTERS: Readonly<RecordFilterState> = { farmerId: '', zoneId: '', cropId: '' };

export function nextFilters(state: RecordFilterState, key: keyof RecordFilterState, value: string): RecordFilterState {
  return { ...state, [key]: value };
}

export function recordFiltersOf(state: RecordFilterState): ProduceFilters {
  const out: ProduceFilters = {};
  if (state.farmerId !== '') out.farmerId = state.farmerId;
  if (state.zoneId !== '') out.zoneId = state.zoneId;
  if (state.cropId !== '') out.cropId = state.cropId;
  return out;
}

// ── Calendar overview ───────────────────────────────────────────────────────

/** Forecast harvests in the month and records without a planting date; null (a dash) with nothing loaded. */
export function calendarOverview(
  items: readonly ProduceRecordSummaryDto[],
  month: string,
): { expectedHarvests: number | null; missingPlanting: number | null } {
  if (items.length === 0) return { expectedHarvests: null, missingPlanting: null };
  return {
    expectedHarvests: items.filter((r) => r.expectedHarvestOn?.startsWith(month)).length,
    missingPlanting: items.filter((r) => r.plantedOn === null).length,
  };
}

// ── Zone & crop breakdown ───────────────────────────────────────────────────

/** The window of the "Expected harvests in 30 days" tile, fixed by its own label. */
const BREAKDOWN_HARVEST_DAYS = 30;
export const OPEN_STATUSES: readonly ProduceRecordStatus[] = ['GROWING', 'PLANNED'];
export const HARVESTED_ONLY: readonly ProduceRecordStatus[] = ['HARVESTED'];

export interface BreakdownKpis {
  farms: number;
  zones: number;
  growingCrops: number;
  harvestIn30: number;
}

const growingCropCount = (items: readonly ProduceRecordSummaryDto[]): number =>
  new Set(items.filter((r) => r.status === 'GROWING').map((r) => r.crop.id)).size;

const harvestsBetween = (items: readonly ProduceRecordSummaryDto[], from: string, to: string | null): ProduceRecordSummaryDto[] =>
  items.filter((r) => r.expectedHarvestOn !== null && r.expectedHarvestOn >= from && (to === null || r.expectedHarvestOn <= to));

export function breakdownKpis(items: readonly ProduceRecordSummaryDto[], today: string): BreakdownKpis | null {
  if (items.length === 0) return null;
  return {
    farms: new Set(items.map((r) => r.farm.id)).size,
    zones: new Set(items.flatMap((r) => (r.zone === null ? [] : [r.zone.id]))).size,
    growingCrops: growingCropCount(items),
    harvestIn30: harvestsBetween(items, today, addDays(today, BREAKDOWN_HARVEST_DAYS)).length,
  };
}

/** The farms (names only) of the first zone among the loaded records. */
export function firstZonePanel(items: readonly ProduceRecordSummaryDto[]): { zone: string; farms: { id: string; name: string }[] } {
  const zone = items.find((r) => r.zone !== null)?.zone ?? null;
  if (zone === null) return { zone: PRODUCE_DASH, farms: [] };
  const farms = new Map<string, string>();
  for (const r of items) if (r.zone?.id === zone.id) farms.set(r.farm.id, r.farm.name);
  return { zone: zone.name, farms: [...farms].map(([id, name]) => ({ id, name })) };
}

export function statusLabel(status: ProduceRecordStatus): string {
  return pt(`wiringFarmers.produce.status.${status}`);
}

export interface BreakdownCard {
  id: string;
  title: string;
  status: string;
  sub: string;
  harvest: string;
}

export function breakdownCard(r: ProduceRecordSummaryDto): BreakdownCard {
  return {
    id: r.id,
    title: pt('wiringFarmers.produce.breakdown.cardTitle', { crop: r.crop.name, farm: r.farm.name }),
    status: statusLabel(r.status),
    sub: pt('wiringFarmers.produce.breakdown.cardSub', {
      zone: r.zone?.name ?? PRODUCE_DASH,
      plot: r.plot.name,
      planted: formatProduceDate(r.plantedOn),
      stage: PRODUCE_DASH,
    }),
    harvest: pt('wiringFarmers.produce.breakdown.expectedHarvest', { date: formatProduceDate(r.expectedHarvestOn) }),
  };
}

// ── Harvest forecast ────────────────────────────────────────────────────────

/** `days` null means All (no end date). */
export const FORECAST_WINDOWS = [
  { days: 30, label: 'pc.forecast.next30' },
  { days: 60, label: 'pc.forecast.next60' },
  { days: 90, label: 'pc.forecast.next90' },
  { days: null, label: 'pc.forecast.all' },
] as const;

export interface ForecastProjection {
  expectedVolume: string;
  activeCropTypes: number;
}

/** Expected yield of the harvests due from today inside the window; crops growing over EVERY loaded record. */
export function forecastProjection(items: readonly ProduceRecordSummaryDto[], days: number | null, today: string): ForecastProjection | null {
  if (items.length === 0) return null;
  const due = harvestsBetween(items, today, days === null ? null : addDays(today, days));
  const kg = due.reduce((sum, r) => sum + (r.expectedYieldKg ?? 0), 0);
  return {
    expectedVolume: kg > 0 ? pt('produce.detail.kgUnit', { count: Math.round(kg) }) : PRODUCE_DASH,
    activeCropTypes: growingCropCount(items),
  };
}

// ── Crop history ────────────────────────────────────────────────────────────

export interface HistoryCard {
  id: string;
  title: string;
  badge: string;
  lines: string[];
}

/** A harvested record as a card. Its id is a UUID and is never shown as a code; season and source are not sent. */
export function historyCard(r: ProduceRecordSummaryDto): HistoryCard {
  return {
    id: r.id,
    title: pt('wiringFarmers.produce.history.title', { crop: r.crop.name, season: PRODUCE_DASH }),
    badge: statusLabel(r.status),
    lines: [
      pt('wiringFarmers.produce.history.farmerLine', { record: PRODUCE_DASH, code: r.farmer.tohfaFarmerId, name: r.farmer.name }),
      pt('wiringFarmers.produce.history.plotLine', { zone: r.zone?.name ?? PRODUCE_DASH, plot: r.plot.name }),
      pt('wiringFarmers.produce.history.datesLine', { planted: formatProduceDate(r.plantedOn), harvested: formatProduceDate(r.actualHarvestOn) }),
      pt('wiringFarmers.produce.history.quantityLine', { quantity: r.actualYieldKg ?? PRODUCE_DASH, source: PRODUCE_DASH }),
    ],
  };
}

export function toggleId(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

// ── Crop record detail ──────────────────────────────────────────────────────

export const GROWTH_STAGE_KEYS = [
  'pc.record.stage1', 'pc.record.stage2', 'pc.record.stage3', 'pc.record.stage4', 'pc.record.stage5', 'pc.record.stage6', 'pc.record.stage7',
] as const;

/** Mobile's seven pills: choosing one changes nothing but the pill. */
export const RECORD_PILL_KEYS = [
  'pc.record.tab.overview', 'pc.record.tab.schedule', 'pc.record.tab.growth', 'pc.record.tab.nutrients', 'pc.record.tab.harvest',
  'pc.record.tab.history', 'pc.record.tab.related',
] as const;

export function recordDetailView(r: ProduceRecordSummaryDto): { title: string; subtitle: string; rows: LabelValue[] } {
  const zonePlot = r.zone === null ? r.plot.name : `${r.zone.name} · ${r.plot.name}`;
  return {
    title: `${r.crop.name} · ${r.id}`,
    subtitle: `${r.farmer.name} · ${zonePlot}`,
    rows: [
      { label: pt('pc.record.id'), value: r.id },
      { label: pt('pc.record.farmer'), value: `${r.farmer.tohfaFarmerId} · ${r.farmer.name}` },
      { label: pt('pc.record.category'), value: PRODUCE_DASH },
      { label: pt('pc.record.zonePlot'), value: zonePlot },
      { label: pt('pc.record.planted'), value: r.plantedOn ?? PRODUCE_DASH },
      { label: pt('pc.record.expected'), value: r.expectedHarvestOn ?? PRODUCE_DASH },
      { label: pt('pc.record.stage'), value: PRODUCE_DASH },
      { label: pt('pc.record.updated'), value: r.updatedAt ?? PRODUCE_DASH },
    ],
  };
}

// ── Calendar day popup ──────────────────────────────────────────────────────

const joined = (parts: readonly (string | null | undefined)[]): string =>
  parts.filter((v): v is string => typeof v === 'string' && v.trim() !== '').join(' · ');

const withCode = (name: string, code: string | undefined): string => (code === undefined || code === '' ? name : pt('pc.day.nameCode', { name, code }));

function mediaText(d: AdminDiaryEntryDetailDto): string {
  return joined([
    d.workers.length > 0 ? `${d.workers.length} ${pt('produce.detail.workers').toLowerCase()}` : null,
    d.photos.length > 0 ? `${d.photos.length} ${pt('produce.detail.photos').toLowerCase()}` : null,
    d.voiceNoteDurationS !== null && d.voiceNoteDurationS > 0
      ? pt('pc.day.voice', { seconds: d.voiceNoteDurationS, label: pt('produce.detail.voiceNote').toLowerCase() })
      : null,
  ]);
}

/**
 * The label/value rows of one event card. `summary` is the record when the calendar's record list holds it, `detail`
 * and `diary` arrive later (their failures are silent), so every row they add is optional.
 */
export function dayEventRows(
  item: ProduceCalendarEventDto,
  summary: ProduceRecordSummaryDto | undefined,
  detail: ProduceRecordDetailDto | undefined,
  diary: AdminDiaryEntryDetailDto | undefined,
): LabelValue[] {
  const rec = detail ?? summary;
  const rows: LabelValue[] = [];
  const add = (label: Parameters<typeof pt>[0], value: string | null | undefined): void => {
    if (value !== null && value !== undefined && value !== '') rows.push({ label: pt(label), value });
  };

  const { crop, farmer, zone, plot } = item.record;
  // A FARM diary entry (livestock / farm maintenance) has no crop, and no plot when it covers the whole farm.
  add('produce.detail.crop', crop === null ? pt('produce.activity.farm') : joined([crop.name, rec?.variety, rec?.crop.botanicalName]));
  add('produce.detail.category', item.activity?.categoryName);
  if (item.stage !== null) add('produce.detail.stage', withCode(item.stage.name, item.stage.code));
  add('produce.detail.farmer', withCode(farmer.name, rec?.farmer.tohfaFarmerId));
  if (plot === null) add('produce.detail.farm', pt('produce.activity.wholeFarm'));
  else {
    const acres = rec?.plot.areaAcres ?? null;
    add('produce.detail.farm', joined([rec?.farm.name, acres === null ? plot.name : withCode(plot.name, pt('produce.detail.acresUnit', { count: acres }))]));
  }
  if (zone !== null) add('produce.detail.zone', withCode(zone.name, rec?.zone?.code));
  if (rec !== undefined) {
    add('produce.detail.status', rec.status);
    if (rec.plantedOn !== null) add('produce.detail.planted', formatProduceDate(rec.plantedOn));
    if (rec.expectedHarvestOn !== null) add('produce.detail.expectedHarvest', formatProduceDate(rec.expectedHarvestOn));
    if (rec.actualHarvestOn !== null) add('produce.detail.actualHarvest', formatProduceDate(rec.actualHarvestOn));
    if (rec.expectedYieldKg !== null) add('produce.detail.expectedYield', pt('produce.detail.kgUnit', { count: rec.expectedYieldKg }));
    if (rec.actualYieldKg !== null) add('produce.detail.actualYield', pt('produce.detail.kgUnit', { count: rec.actualYieldKg }));
  }
  if (detail !== undefined) {
    add('produce.detail.soil', joined([detail.plot.soilType, detail.plot.irrigationType, detail.plot.sunExposure]));
    add('produce.detail.relatedLogs', pt('pc.day.logs', { diary: detail.related.diaryEntryCount, inputs: detail.related.inputLogCount }));
  }
  if (diary !== undefined) {
    add('produce.detail.timeDuration', joined([diary.activityTime, formatEventDuration(diary.minutes)]));
    add('produce.detail.activityDetails', mediaText(diary));
    if (diary.addedOnBehalf) add('produce.detail.loggedBy', diary.createdByAdminName);
  }
  return rows;
}

/** The free-form fields a diary activity carries, unreadable ones dropped. */
export function activityFieldRows(diary: AdminDiaryEntryDetailDto | undefined): LabelValue[] {
  return Object.entries(diary?.activityFields ?? {}).flatMap(([key, raw]) => {
    const value = formatActivityFieldValue(raw);
    return value === null ? [] : [{ label: formatActivityFieldLabel(key), value }];
  });
}
