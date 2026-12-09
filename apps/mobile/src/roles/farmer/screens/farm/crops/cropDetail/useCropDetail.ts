import { useCallback, useEffect, useState } from 'react';
import {
  getDiaryTaxonomy,
  listDiaryPlots,
  type DiaryEntrySummary,
  type DiaryPlot,
  type DiarySubActivity,
} from '../../../../api/farmDiary';
import { getFarmCrop, getNpkContribution, listCropMilestones, type FarmCropResponse } from '../../../../api/crops';
import { getFarms } from '../../../../api/farms';
import { getMyWorkforceCropHoursSummary, type CropHoursSummary } from '../../../../api/workforce';
import { loadInputApplications } from '../inputApplications';
import { fetchAllDiaryEntries, subActivitiesByKey } from '../../diary/diaryLookups';
import { LINKED_RECORDS_LOADING, type CropLinkedRecords } from './linkedRecords';

export interface UseCropDetailResult {
  farmCrop: FarmCropResponse | null;
  cropPlot: DiaryPlot | null;
  /** This crop's own diary entries (every page), not the whole plot's. */
  diaryEntries: DiaryEntrySummary[] | null;
  /** Diary taxonomy sub-activities by key, for row titles; empty until (or if never) loaded. */
  subActivityByKey: ReadonlyMap<string, DiarySubActivity>;
  /** The LINKED RECORDS sources, each loading/failing on its own (see ./linkedRecords.ts). */
  linked: CropLinkedRecords;
  loadingCrop: boolean;
  cropError: unknown | null;
  loadCropDetail: () => Promise<void>;
}

type ReadyValue<K extends keyof CropLinkedRecords> = Extract<CropLinkedRecords[K], { status: 'ready' }>['value'];

/**
 * Labour for this crop, read the way CropWorkforceHoursScreen reads it: the
 * farmer's (first) farm, then that farm's crop-hours summary. `null` when the
 * farmer has no farm, so there is nothing real to show.
 */
async function loadWorkforceSummary(cropId: string, signal: AbortSignal): Promise<CropHoursSummary | null> {
  const farms = await getFarms(signal);
  const farmId = farms[0]?.id;
  if (!farmId) return null;
  return getMyWorkforceCropHoursSummary(farmId, cropId);
}

const NO_SUB_ACTIVITIES: ReadonlyMap<string, DiarySubActivity> = new Map();

/**
 * The diary taxonomy only names the rows, so a failure (or a slow taxonomy)
 * must neither fail nor hold up Crop Detail: it loads on its own, resolves to
 * an empty map on failure, and until then the rows show humanised keys.
 */
async function loadSubActivityNames(signal: AbortSignal): Promise<ReadonlyMap<string, DiarySubActivity>> {
  try {
    return subActivitiesByKey(await getDiaryTaxonomy(signal));
  } catch {
    return NO_SUB_ACTIVITIES;
  }
}

/**
 * Real farm_crops row (+ its plot + this crop's diary entries) for CROP DETAILS,
 * LINKED RECORDS and RECENT DIARY ENTRIES, plus the four Linked Records
 * sources (milestones, inputs, workforce, NPK).
 *
 * The Linked Records loads do not gate the screen: each one settles into its
 * own slot, so a slow or failed one shows '—' on its card while the rest of
 * Crop Detail renders. Only the lifecycle stage on CROP DETAILS still comes
 * from a preset (no backing table).
 *
 * Note: GET .../milestones initialises the crop's milestones from templates on
 * first read and audits that (BR-57b/e), so opening Crop Detail can initialise
 * them exactly as opening the Milestones screen does. Accepted by the owner.
 */
export function useCropDetail(cropId: string | undefined): UseCropDetailResult {
  const [farmCrop, setFarmCrop] = useState<FarmCropResponse | null>(null);
  const [cropPlot, setCropPlot] = useState<DiaryPlot | null>(null);
  const [diaryEntries, setDiaryEntries] = useState<DiaryEntrySummary[] | null>(null);
  const [subActivityByKey, setSubActivityByKey] = useState<ReadonlyMap<string, DiarySubActivity>>(NO_SUB_ACTIVITIES);
  const [linked, setLinked] = useState<CropLinkedRecords>(LINKED_RECORDS_LOADING);
  const [linkedReloadKey, setLinkedReloadKey] = useState(0);
  const [loadingCrop, setLoadingCrop] = useState(Boolean(cropId));
  const [cropError, setCropError] = useState<unknown | null>(null);

  const loadCrop = useCallback(async () => {
    if (!cropId) return;
    setLoadingCrop(true);
    setCropError(null);
    try {
      const fetchedCrop = await getFarmCrop(cropId);
      // No backend filter exists for "diary entries for this crop" (only by
      // plotId/date/month/categoryKey — see farm-diary.schema.ts's
      // listDiaryEntriesQuery, which is .strict(), so an unknown farmCropId
      // param would be rejected). An entry's plot never changes and every
      // entry carries its farmCropId, so: read every page of the crop's plot,
      // then keep only this crop's entries. A plot can hold several crops
      // (e.g. Beans and Carrot on one terrace); counting the plot was the bug.
      const [plots, plotDiary] = await Promise.all([
        listDiaryPlots(),
        fetchAllDiaryEntries({ plotId: fetchedCrop.plotId }),
      ]);
      setFarmCrop(fetchedCrop);
      setCropPlot(plots.find((p) => p.id === fetchedCrop.plotId) ?? null);
      setDiaryEntries(plotDiary.filter((e) => e.farmCropId === fetchedCrop.id));
    } catch (err: unknown) {
      setCropError(err);
    } finally {
      setLoadingCrop(false);
    }
  }, [cropId]);

  useEffect(() => {
    void loadCrop();
  }, [loadCrop]);

  useEffect(() => {
    const controller = new AbortController();
    void loadSubActivityNames(controller.signal).then((names) => {
      if (!controller.signal.aborted) setSubActivityByKey(names);
    });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!cropId) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    setLinked(LINKED_RECORDS_LOADING);

    function settle<K extends keyof CropLinkedRecords>(key: K, promise: Promise<ReadyValue<K>>): void {
      promise.then(
        (value) => {
          if (!signal.aborted) setLinked((prev) => ({ ...prev, [key]: { status: 'ready', value } }));
        },
        () => {
          if (!signal.aborted) setLinked((prev) => ({ ...prev, [key]: { status: 'error' } }));
        },
      );
    }

    settle('milestones', listCropMilestones(cropId, signal));
    // The crop's name/zone only label rows; the count needs just the id.
    settle('inputs', loadInputApplications({ mode: 'history', crop: { id: cropId, name: '', zone: null } }, signal));
    settle('workforce', loadWorkforceSummary(cropId, signal));
    settle('npk', getNpkContribution(cropId, signal));

    return () => controller.abort();
  }, [cropId, linkedReloadKey]);

  // Retry (from the screen's error state) reloads the Linked Records too.
  const loadCropDetail = useCallback(async () => {
    setLinkedReloadKey((k) => k + 1);
    await loadCrop();
  }, [loadCrop]);

  return { farmCrop, cropPlot, diaryEntries, subActivityByKey, linked, loadingCrop, cropError, loadCropDetail };
}
