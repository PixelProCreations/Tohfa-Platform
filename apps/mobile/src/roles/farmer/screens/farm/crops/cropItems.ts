import { useCallback, useEffect, useState } from 'react';
import { t } from '../../../../../i18n/farmer';
import { authPalette as P, colors } from '../../../theme';
import { listDiaryPlots, type DiaryPlot } from '../../../api/farmDiary';
import {
  listFarmCrops,
  type FarmCropResponse,
  type FarmCropStatus,
} from '../../../api/crops';
import { formatAppliedDate } from './inputApplications';

/**
 * The crop view-model the farmer crop screens pass between each other
 * (ProduceCalendar -> CropDetail -> milestones/inputs/workforce/NPK, and the
 * input/pest/attendance crop pickers).
 *
 * It used to be backed by an in-memory mock list with ids like `"crop-1"`.
 * Every `CropItem` is now built by `toCropItem()` from a real `farm_crops`
 * row, so `id` is always the backend UUID and can be sent to any API that
 * takes a `farmCropId`, or re-fetched with `getFarmCrop(id)`.
 *
 * Fields the API has no source for are left empty rather than invented:
 * `imageUri` is never set, and there is no "action due" concept (no
 * fertigation/pest schedule backs it). The crop type's picture (BR-263) is
 * `imageUrl`, from the row's `cropImageUrl`.
 */
export type CropIllustrationType = 'carrot' | 'tomato' | 'cabbage' | 'custom';

export interface CropItem {
  /** Real `farm_crops.id` (UUID). */
  id: string;
  name: string;
  /** The farmer's own seed variety, or '' when none (see displayVariety). Show it via cropDisplayTitle. */
  variety: string;
  cropType: CropIllustrationType;
  zone: string;
  zoneShort: string;
  /**
   * Real id of the plot (zone) the crop is on, when the item was built from a
   * farm_crops row. Used where an API only accepts a `farmCropId` on that same
   * plot (e.g. a pest detection).
   */
  plotId?: string | undefined;
  area: string;
  /** Days since `plantedOn`; null when no planting date was recorded. */
  daysOld: number | null;
  statusType: 'ready' | 'harvest' | 'growing';
  /** Days until `expectedHarvestOn` (0 once due); null when no expected date was recorded. */
  statusDays: number | null;
  statusText: string;
  accentColor: string;
  imageUri?: string | undefined;
  /**
   * BR-263: the crop type's picture (a 15-minute signed URL from the farm crop
   * row's `cropImageUrl`), or null when it has none. Render it with CropThumb,
   * which falls back to the screen's icon when it is null or fails to load.
   */
  imageUrl?: string | null | undefined;
  /**
   * BR-263 item 10: the crop type's category (from the farm crop row), null when
   * it has none. Label it with cropCategoryLabel() (cropCategories.ts).
   */
  categorySlug?: string | null | undefined;
  categoryName?: string | null | undefined;
  /**
   * The farm_crops status, when the screen that built this item knows it.
   * Only the Harvested Crops list sets it today, so Crop Detail and the
   * screens it links to can show a HARVESTED crop as a read-only history.
   */
  cropStatus?: FarmCropStatus | undefined;
}

/** A real farm crop, the plot it is on, and its derived view-model. */
export interface FarmCropEntry {
  crop: FarmCropResponse;
  plot: DiaryPlot;
  item: CropItem;
}

/** The statuses the "active crops" pickers and calendar show. */
export const ACTIVE_CROP_STATUSES: readonly FarmCropStatus[] = ['PLANNED', 'GROWING'];

const MS_PER_DAY = 86_400_000;
/** The list endpoint's max page size (crops.schema.ts's listFarmCropsQuery). */
const PAGE_LIMIT = 100;

/** Whole-day difference, `b - a`. */
export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);
}

/**
 * Picks which built-in illustration to draw. This is only a choice of
 * picture, derived from the crop's real name / crop_master icon key;
 * anything unrecognised gets the generic illustration.
 */
export function cropIllustrationType(crop: {
  cropName: string;
  cropIconKey: string | null;
}): CropIllustrationType {
  const key = `${crop.cropIconKey ?? ''} ${crop.cropName}`.toLowerCase();
  if (key.includes('carrot')) return 'carrot';
  if (key.includes('tomato')) return 'tomato';
  if (key.includes('cabbage')) return 'cabbage';
  return 'custom';
}

/**
 * The farmer's OWN seed variety for display, or '' when they entered none or it
 * only repeats the crop name (case-insensitive). Owner 2026-12-14: a crop with
 * no variety used to read "Avocado — Avocado" because `variety` fell back to
 * the crop name.
 *
 * This is deliberately never the Crop Master's variety (e.g. "TKD.1"): BR-257
 * hides that from farmers, so it is not on any farmer type.
 */
export function displayVariety(cropName: string, variety: string | null | undefined): string {
  const own = (variety ?? '').trim();
  return own && own.toLowerCase() !== cropName.trim().toLowerCase() ? own : '';
}

/** "Carrot — Nantes", or just "Carrot" when there is no distinct variety (see displayVariety). */
export function cropDisplayTitle(cropName: string, variety: string | null | undefined): string {
  const own = displayVariety(cropName, variety);
  return own ? t('farmer.crops.calendar.cropTitle', { name: cropName, variety: own }) : cropName;
}

/** "Zone A · Nantes" on the crop cards, or just "Zone A" when there is no distinct variety. */
export function zoneAndVariety(zone: string, cropName: string, variety: string | null | undefined): string {
  const own = displayVariety(cropName, variety);
  return own ? `${zone} · ${own}` : zone;
}

/** Maps a real farm_crops row (+ its plot) onto the shared `CropItem` shape. */
export function toCropItem(crop: FarmCropResponse, plot: DiaryPlot, today: Date = new Date()): CropItem {
  const plantedOn = crop.plantedOn ? new Date(crop.plantedOn) : null;
  const expectedHarvestOn = crop.expectedHarvestOn ? new Date(crop.expectedHarvestOn) : null;
  const daysOld = plantedOn ? Math.max(0, daysBetween(plantedOn, today)) : null;
  const daysToHarvest = expectedHarvestOn ? daysBetween(today, expectedHarvestOn) : null;
  const isDue = daysToHarvest !== null && daysToHarvest <= 0;

  let statusText: string;
  if (daysToHarvest === null) {
    statusText = t(
      crop.status === 'PLANNED'
        ? 'farmer.crops.activeCrops.statusPlanned'
        : 'farmer.crops.activeCrops.statusGrowingNoDate',
    );
  } else if (daysToHarvest < 0) {
    statusText = t('farmer.crops.activeCrops.statusOverdue', { days: Math.abs(daysToHarvest) });
  } else if (daysToHarvest === 0) {
    statusText = t('farmer.crops.calendar.statusDueToday');
  } else {
    statusText = t('farmer.crops.activeCrops.statusHarvestIn', { days: daysToHarvest });
  }

  return {
    id: crop.id,
    name: crop.cropName,
    variety: displayVariety(crop.cropName, crop.seedVariety),
    cropType: cropIllustrationType(crop),
    zone: plot.name,
    zoneShort: plot.name,
    plotId: plot.id,
    area: plot.areaAcres !== null ? t('farmer.crops.activeCrops.areaAcres', { area: plot.areaAcres }) : '',
    daysOld,
    statusType: isDue ? 'ready' : daysToHarvest !== null ? 'harvest' : 'growing',
    statusDays: daysToHarvest === null ? null : Math.max(0, daysToHarvest),
    statusText,
    accentColor: isDue ? P.twOrange500 : crop.status === 'GROWING' ? colors.brandGreen : P.twBlue600,
    imageUrl: crop.cropImageUrl ?? null,
    categorySlug: crop.categorySlug ?? null,
    categoryName: crop.categoryName ?? null,
  };
}

// ─────────────────────────────────────────────
// Harvested crops (HarvestedCropsScreen)
// ─────────────────────────────────────────────

/** Shown wherever the API has no value; never replaced by an estimate. */
const NO_VALUE = '—';
/** Yields are display-only kg figures; two decimals hides float noise (0.1 + 0.2). */
const YIELD_DECIMALS_FACTOR = 100;

export interface HarvestedCropData extends CropItem {
  cropStatus: 'HARVESTED';
  /** Calendar day (YYYY-MM-DD) of the actual harvest; null when not recorded. Used for ordering. */
  harvestedOn: string | null;
  plantedOnText: string;
  harvestedOnText: string;
  /** "Planted 1 Jun 2026 → Harvested 25 Aug 2026". */
  datesText: string;
  /** Whole days from planting to actual harvest; null unless both dates are recorded. */
  seasonDays: number | null;
  seasonText: string;
  /** The ACTUAL yield the server recorded; null when none (the expected yield is never shown instead). */
  yieldKg: number | null;
  yieldText: string;
}

function calendarDay(iso: string | null): string | null {
  return iso ? iso.slice(0, 10) : null;
}

function formatDay(day: string | null): string {
  return day ? formatAppliedDate(day, true) : NO_VALUE;
}

function roundYield(kg: number): number {
  return Math.round(kg * YIELD_DECIMALS_FACTOR) / YIELD_DECIMALS_FACTOR;
}

/**
 * Maps a real HARVESTED farm_crops row (+ its plot) onto the Harvested Crops
 * card. Pure: dates, season length and yield come only from the row; anything
 * the server did not record is shown as "—".
 */
export function toHarvestedCropData(crop: FarmCropResponse, plot: DiaryPlot): HarvestedCropData {
  const plantedOn = calendarDay(crop.plantedOn);
  const harvestedOn = calendarDay(crop.actualHarvestOn);
  const plantedOnText = formatDay(plantedOn);
  const harvestedOnText = formatDay(harvestedOn);
  const seasonDays =
    plantedOn && harvestedOn ? Math.max(0, daysBetween(new Date(plantedOn), new Date(harvestedOn))) : null;
  const yieldKg = crop.actualYieldKg;

  return {
    id: crop.id,
    name: crop.cropName,
    variety: displayVariety(crop.cropName, crop.seedVariety),
    cropType: cropIllustrationType(crop),
    zone: plot.name,
    zoneShort: plot.name,
    area: plot.areaAcres !== null ? t('farmer.crops.activeCrops.areaAcres', { area: plot.areaAcres }) : '',
    daysOld: plantedOn ? Math.max(0, daysBetween(new Date(plantedOn), new Date())) : null,
    statusType: 'harvest',
    statusDays: 0,
    statusText: t('farmer.crops.status.harvested'),
    accentColor: P.twBlue600,
    imageUrl: crop.cropImageUrl ?? null,
    categorySlug: crop.categorySlug ?? null,
    categoryName: crop.categoryName ?? null,
    cropStatus: 'HARVESTED',
    harvestedOn,
    plantedOnText,
    harvestedOnText,
    datesText: t('farmer.crops.harvestedCrops.plantedToHarvested', {
      planted: plantedOnText,
      harvested: harvestedOnText,
    }),
    seasonDays,
    seasonText: seasonDays === null ? NO_VALUE : t('farmer.crops.harvestedCrops.seasonDays', { days: seasonDays }),
    yieldKg,
    yieldText: t('farmer.crops.harvestedCrops.yieldLine', {
      yield: yieldKg === null ? NO_VALUE : t('farmer.crops.harvestedCrops.yieldKg', { qty: roundYield(yieldKg) }),
    }),
  };
}

/** Newest actual harvest first; crops with no recorded harvest date last. Returns a new array. */
export function sortHarvestedNewestFirst(cards: readonly HarvestedCropData[]): HarvestedCropData[] {
  return [...cards].sort((a, b) => {
    if (a.harvestedOn === b.harvestedOn) return 0;
    if (a.harvestedOn === null) return 1;
    if (b.harvestedOn === null) return -1;
    return a.harvestedOn < b.harvestedOn ? 1 : -1;
  });
}

export interface HarvestedCropsSummary {
  count: number;
  /** Sum of the recorded actual yields, or "—" when no crop has one. */
  totalYieldText: string;
  /** The most recent actual harvest date, or "—" when none is recorded. */
  lastHarvestText: string;
}

/** The Harvested | Total Yield | Last Harvest summary bar. */
export function summarizeHarvestedCrops(cards: readonly HarvestedCropData[]): HarvestedCropsSummary {
  const yields = cards.map((c) => c.yieldKg).filter((kg): kg is number => kg !== null);
  const totalYield = roundYield(yields.reduce((sum, kg) => sum + kg, 0));
  const lastHarvest = cards.reduce<string | null>(
    (latest, c) => (c.harvestedOn !== null && (latest === null || c.harvestedOn > latest) ? c.harvestedOn : latest),
    null,
  );
  return {
    count: cards.length,
    totalYieldText: yields.length === 0 ? NO_VALUE : t('farmer.crops.harvestedCrops.yieldKg', { qty: totalYield }),
    lastHarvestText: formatDay(lastHarvest),
  };
}

/** Every crop on one plot. The endpoint is cursor-paginated, so this follows every page. */
async function listAllPlotCrops(plotId: string, signal?: AbortSignal): Promise<FarmCropResponse[]> {
  const items: FarmCropResponse[] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await listFarmCrops(
      plotId,
      { limit: PAGE_LIMIT, ...(cursor !== undefined ? { cursor } : {}) },
      signal,
    );
    items.push(...page.items);
    if (!page.page.hasMore || page.page.nextCursor === null) return items;
    cursor = page.page.nextCursor;
  }
}

/**
 * The farmer's plots and every crop on them. The real crops endpoint is
 * per-plot, so this queries each plot (same approach as ActiveCropsScreen).
 * `statuses` filters client-side; omit it to get every status.
 */
export async function loadFarmCropEntries(
  options: { statuses?: readonly FarmCropStatus[]; signal?: AbortSignal } = {},
): Promise<{ plots: DiaryPlot[]; entries: FarmCropEntry[] }> {
  const { statuses, signal } = options;
  const plots = await listDiaryPlots(signal);
  const perPlot = await Promise.all(
    plots.map(async (plot) => ({ plot, crops: await listAllPlotCrops(plot.id, signal) })),
  );
  const today = new Date();
  const entries: FarmCropEntry[] = [];
  for (const { plot, crops } of perPlot) {
    for (const crop of crops) {
      if (statuses && !statuses.includes(crop.status)) continue;
      entries.push({ crop, plot, item: toCropItem(crop, plot, today) });
    }
  }
  return { plots, entries };
}

/**
 * Only GROWING crops: for pickers where the farmer logs something done to a
 * crop that is in the ground (an input, a pest treatment, a pest sighting).
 * A PLANNED crop is not planted yet; per BR-254 its first milestone moves it to
 * GROWING, so it is offered there only afterwards.
 */
export const IN_GROUND_CROP_STATUSES: readonly FarmCropStatus[] = ['GROWING'];

/**
 * The farmer's crops as `CropItem`s, for the crop pickers on the input, pest
 * and attendance screens. By default the active (PLANNED / GROWING) crops;
 * pass `statuses` (e.g. IN_GROUND_CROP_STATUSES) to narrow it.
 */
export function useActiveCropItems(options: { statuses?: readonly FarmCropStatus[] } = {}): {
  items: CropItem[];
  loading: boolean;
  error: unknown | null;
  reload: () => Promise<void>;
} {
  // A stable string key, so a caller passing a fresh array literal on every
  // render does not refetch on every render.
  const statusKey = (options.statuses ?? ACTIVE_CROP_STATUSES).join(',');
  const [items, setItems] = useState<CropItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const statuses = statusKey.split(',') as FarmCropStatus[];
      const { entries } = await loadFarmCropEntries({ statuses });
      setItems(entries.map((e) => e.item));
    } catch (err: unknown) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [statusKey]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { items, loading, error, reload };
}
