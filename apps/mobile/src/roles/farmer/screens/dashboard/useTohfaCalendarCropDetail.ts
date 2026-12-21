import { useCallback, useEffect, useState } from 'react';
import { isMoney, parseMoney, type Money } from '@tohfa/shared-types';
import { listCropMilestoneTemplates, type CropMilestoneTemplateResponse } from '../../api/crops';
import { getFairPriceCeilings, getFairPriceHistory, SELLABLE_GRADES, type FairPriceCeiling, type Grade } from '../../api/listings';
import { getCommunityPlantingSummary, isCommunityPlantingUnavailable, type CommunityPlantingSummary } from '../../api/community';
import { priceHistoryGroups, type PriceHistoryGroup } from './tohfaCalendarFairPrices';
import type { OwnPlanting } from './tohfaCalendarLogic';
import { loadOwnPlantings } from './useTohfaCalendarCrops';

export type DetailLoadState = 'loading' | 'ready' | 'error';

interface Load<T> {
  state: DetailLoadState;
  data: T | null;
  /** The rejection of the last load, for callers that tell error kinds apart. */
  error: unknown;
  retry: () => void;
}

/** One abortable load with its own retry, so each card of the detail fails and retries on its own. */
function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, key: string, enabled = true): Load<T> {
  const [state, setState] = useState<DetailLoadState>('loading');
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!enabled) return undefined;
    const controller = new AbortController();
    setState('loading');
    load(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setData(result);
        setError(null);
        setState('ready');
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setData(null);
        setError(e);
        setState('error');
      });
    return () => controller.abort();
    // `load` is rebuilt every render; `key` (the crop id) is what identifies the request.
  }, [key, reloadKey, enabled]);

  const retry = useCallback(() => setReloadKey((k) => k + 1), []);
  return { state, data, error, retry };
}

export interface CalendarStages {
  rows: CropMilestoneTemplateResponse[];
  /** BR-57b: the server fell back to the universal templates (cropMasterId null), not the crop's own. */
  universal: boolean;
}

export interface CeilingRow {
  grade: Grade;
  price: Money;
}

/**
 * D6: only this crop's own released row, or why it is not shown. Never
 * `totals` or `other` (BR-136, T5): no figure the server withheld is derived.
 */
export type CropCommunity =
  | { kind: 'loading' }
  | { kind: 'released'; farmers: number; quantityKg: number }
  | { kind: 'withheld'; minGroupSize: number }
  | { kind: 'unavailable' }
  | { kind: 'error' };

export interface TohfaCalendarCropDetail {
  stages: { state: DetailLoadState; value: CalendarStages | null; retry: () => void };
  prices: { state: DetailLoadState; rows: CeilingRow[]; retry: () => void };
  /** BR-08: the ceiling windows of this crop per grade, newest first. */
  history: { state: DetailLoadState; groups: PriceHistoryGroup[]; retry: () => void };
  community: CropCommunity;
  retryCommunity: () => void;
  /** BR-294 item 5: the farmer's plantings, loaded here only when the calendar had not loaded them. */
  plantings: { state: DetailLoadState; items: OwnPlanting[]; retry: () => void };
}

/** BR-07 / D9: one row per sellable grade with a well-formed ceiling in force today, GRADE_1 first. */
export function ceilingRows(items: readonly FairPriceCeiling[], cropMasterId: string): CeilingRow[] {
  const rows: CeilingRow[] = [];
  for (const grade of SELLABLE_GRADES) {
    const row = items.find((i) => i.cropId === cropMasterId && i.grade === grade && isMoney(i.ceilingPrice));
    if (row !== undefined) rows.push({ grade, price: parseMoney(row.ceilingPrice) });
  }
  return rows;
}

/** D12: stages in sequence order; universal when every template is a crop-less (BR-57b) one. */
export function calendarStages(rows: readonly CropMilestoneTemplateResponse[]): CalendarStages {
  const sorted = [...rows].sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  return { rows: sorted, universal: sorted.length > 0 && sorted.every((r) => r.cropMasterId === null) };
}

/** D6: this crop's released row from the community summary, else "withheld" with the server's k. */
export function cropCommunityOf(summary: CommunityPlantingSummary, cropMasterId: string): CropCommunity {
  const row = summary.byCrop.find((c) => c.cropMasterId === cropMasterId);
  return row === undefined
    ? { kind: 'withheld', minGroupSize: summary.minGroupSize }
    : { kind: 'released', farmers: row.farmers, quantityKg: row.quantityKg };
}

/**
 * BR-290 (brief 19, M3): the crop detail's three independent loads. Growth
 * stages, today's ceilings (always asked with the crop id: one crop has at most
 * three rows) and the community count each load, fail and retry on their own.
 */
export function useTohfaCalendarCropDetail(cropMasterId: string, ownPlantings: { items: OwnPlanting[]; loaded: boolean }): TohfaCalendarCropDetail {
  const stages = useLoad((signal) => listCropMilestoneTemplates(cropMasterId, signal), cropMasterId);
  const prices = useLoad((signal) => getFairPriceCeilings(cropMasterId, undefined, signal), cropMasterId);
  const history = useLoad((signal) => getFairPriceHistory(cropMasterId, undefined, signal), cropMasterId);
  const community = useLoad(
    (signal) => getCommunityPlantingSummary({ crop: cropMasterId, month: null, region: null }, signal),
    cropMasterId,
  );
  // The calendar's own request is cancelled when it unmounts, so plantings that
  // were still loading (or failed) when the crop was tapped are asked for here.
  const own = useLoad(loadOwnPlantings, 'plantings', !ownPlantings.loaded);

  let communityView: CropCommunity;
  if (community.state === 'loading') communityView = { kind: 'loading' };
  else if (community.state === 'error') {
    communityView = isCommunityPlantingUnavailable(community.error) ? { kind: 'unavailable' } : { kind: 'error' };
  } else communityView = cropCommunityOf(community.data!, cropMasterId);

  return {
    stages: { state: stages.state, value: stages.data === null ? null : calendarStages(stages.data), retry: stages.retry },
    prices: { state: prices.state, rows: prices.data === null ? [] : ceilingRows(prices.data.items, cropMasterId), retry: prices.retry },
    history: {
      state: history.state,
      groups: history.data === null ? [] : priceHistoryGroups(history.data.items, cropMasterId),
      retry: history.retry,
    },
    community: communityView,
    retryCommunity: community.retry,
    plantings: ownPlantings.loaded
      ? { state: 'ready', items: ownPlantings.items, retry: own.retry }
      : { state: own.state, items: own.data?.items ?? [], retry: own.retry },
  };
}
