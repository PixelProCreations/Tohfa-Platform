import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { t } from '../../../../../../i18n/farmer';
import { formatErrorMessage } from '../../../../../../shell/api/client';
import { getFarms, getPlots, type Farm, type Plot } from '../../../../api/farms';
import {
  listPestDetections,
  listPestLibrary,
  listPestTreatmentLogs,
  listPestTreatmentReminders,
  updatePestDetection,
  type PestDetection,
  type PestTreatmentLog,
  type UpdatePestDetectionInput,
} from '../../../../api/pest';
import { defaultSoilFarmId } from '../../soil/soilFarmChoice';
import { formatIsoDisplayShort } from './dateUtils';
import { appAlert } from '@tohfa/mobile-ui';

export type DetectionFilterTab = 'All' | 'Ongoing' | 'Resolved' | 'Recurring';

const NO_PLOTS: readonly Plot[] = [];

/** Newest first across zones: the order the API already uses inside one zone. */
function newestFirst(a: PestDetection, b: PestDetection): number {
  if (a.detectedOn !== b.detectedOn) return b.detectedOn.localeCompare(a.detectedOn);
  return b.createdAt.localeCompare(a.createdAt);
}

/**
 * Data layer of PestManagementScreen: which farm, its zones, the next-treatment
 * stat, the detections list, and the detail view's reference/treatment history.
 *
 * A farmer runs ONE operation with land in several places, each its own farm
 * row with its own zones. The hub used to take a blind `farms[0]` and that
 * farm's `plots[0]`, so a second farm and every zone after the first were
 * unreachable. Now:
 *  - the farm is the route's `farmId` when it is one of the farmer's farms, else
 *    the primary farm, else the first (`defaultSoilFarmId`, the soil hub's rule),
 *    and `selectFarm` switches it;
 *  - detections and reminders are read from EVERY zone of that farm (one request
 *    per zone, merged). A failed zone request fails the list -- a shorter list
 *    would read as "no pests there";
 *  - a detection's own `plotId` is used for its treatment history, its status
 *    update and the zone name shown with it.
 *
 * `detailActive` is true while the detail view is showing; the detail fetch
 * only runs then.
 */
export function usePestDetections(farmId: string | undefined, detailActive: boolean) {
  // ── The farmer's farms and the one this screen shows ──
  const [farms, setFarms] = useState<Farm[]>([]);
  const [resolvedFarmId, setResolvedFarmId] = useState('');
  // Zones are kept with the farm they were loaded for, so a render between a farm
  // switch and its zones arriving never pairs the new farm with the old zones.
  const [zones, setZones] = useState<{ farmId: string; plots: readonly Plot[] }>({ farmId: '', plots: NO_PLOTS });
  const [contextLoading, setContextLoading] = useState(true);
  const [contextError, setContextError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setContextLoading(true);
      setContextError(null);
      try {
        const list = await getFarms();
        if (cancelled) return;
        setFarms(list);
        const fid = defaultSoilFarmId(list, farmId);
        if (!fid) {
          setContextError(t('farmer.pestManagement.error.noFarm'));
          setContextLoading(false);
          return;
        }
        setResolvedFarmId((current) => defaultSoilFarmId(list, current || fid));
      } catch (err) {
        if (!cancelled) {
          setContextError(formatErrorMessage(err, t('farmer.pestManagement.error.loadFarm')));
          setContextLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // `farmId` is only the opening preference: the route echoing the farmer's
    // own choice back into it (onFarmChange) must not refetch the farms.
  }, []);

  useEffect(() => {
    if (!resolvedFarmId) return undefined;
    let cancelled = false;
    setContextLoading(true);
    setContextError(null);
    void (async () => {
      try {
        const plots = await getPlots(resolvedFarmId);
        if (cancelled) return;
        if (plots.length === 0) setContextError(t('farmer.pestManagement.error.noZones'));
        setZones({ farmId: resolvedFarmId, plots });
      } catch (err) {
        if (!cancelled) setContextError(formatErrorMessage(err, t('farmer.pestManagement.error.loadFarm')));
      } finally {
        if (!cancelled) setContextLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [resolvedFarmId]);

  const farmPlots = zones.farmId === resolvedFarmId ? zones.plots : NO_PLOTS;
  const farmPlotIds = useMemo(() => farmPlots.map((p) => p.id), [farmPlots]);
  /** Zone name by id, for the zone each detection is on. */
  const plotNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const p of farmPlots) names[p.id] = p.name;
    return names;
  }, [farmPlots]);

  const currentFarm = farms.find((f) => f.id === resolvedFarmId);

  // ── Next Treatment hub stat: earliest upcoming reminder on any zone of the farm ──
  const [nextTreatmentLabel, setNextTreatmentLabel] = useState<string | null>(null);

  useEffect(() => {
    setNextTreatmentLabel(null);
    if (!resolvedFarmId || farmPlotIds.length === 0) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        const perZone = await Promise.all(farmPlotIds.map((pid) => listPestTreatmentReminders(resolvedFarmId, pid)));
        const upcoming = perZone
          .flat()
          .filter((r) => r.status === 'Upcoming')
          .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
        if (!cancelled) setNextTreatmentLabel(upcoming[0] ? formatIsoDisplayShort(upcoming[0].dueDate) : null);
      } catch {
        // The tile shows "—" rather than a date taken from only some zones.
        if (!cancelled) setNextTreatmentLabel(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [resolvedFarmId, farmPlotIds]);

  // ── Detections ──
  const [selectedDetection, setSelectedDetection] = useState<PestDetection | null>(null);
  const [detections, setDetections] = useState<PestDetection[]>([]);
  const [detectionsLoading, setDetectionsLoading] = useState(false);
  const [detectionsError, setDetectionsError] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<DetectionFilterTab>('All');
  /** Only the newest load may write its result (a farm switch starts a new one). */
  const detectionsRequest = useRef(0);

  const loadDetections = useCallback(async () => {
    const request = ++detectionsRequest.current;
    setDetections([]);
    setDetectionsError(null);
    if (!resolvedFarmId || farmPlotIds.length === 0) return;
    setDetectionsLoading(true);
    try {
      const perZone = await Promise.all(farmPlotIds.map((pid) => listPestDetections(resolvedFarmId, pid)));
      if (request === detectionsRequest.current) setDetections(perZone.flat().sort(newestFirst));
    } catch (err) {
      if (request === detectionsRequest.current) {
        setDetectionsError(formatErrorMessage(err, t('farmer.pestManagement.error.loadDetections')));
      }
    } finally {
      if (request === detectionsRequest.current) setDetectionsLoading(false);
    }
  }, [resolvedFarmId, farmPlotIds]);

  useEffect(() => {
    void loadDetections();
  }, [loadDetections]);

  /** Switches the farm this screen shows; returns false when it is already shown. */
  const selectFarm = useCallback(
    (nextFarmId: string): boolean => {
      if (!nextFarmId || nextFarmId === resolvedFarmId) return false;
      setSelectedDetection(null);
      setResolvedFarmId(nextFarmId);
      return true;
    },
    [resolvedFarmId],
  );

  // ── Detection detail view: reference treatments (from the pest library) and
  // this detection's own treatment history (its zone's treatment logs, filtered
  // to the ones recorded against it). ──
  const [referenceTreatments, setReferenceTreatments] = useState<string[]>([]);
  const [detailTreatmentHistory, setDetailTreatmentHistory] = useState<PestTreatmentLog[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  useEffect(() => {
    if (!detailActive || !selectedDetection || !resolvedFarmId) return;
    let cancelled = false;
    void (async () => {
      setDetailLoading(true);
      try {
        const [libraryMatches, logs] = await Promise.all([
          listPestLibrary({ q: selectedDetection.pestName }),
          listPestTreatmentLogs(resolvedFarmId, selectedDetection.plotId),
        ]);
        if (cancelled) return;
        setReferenceTreatments(libraryMatches[0]?.organicTreatments ?? []);
        setDetailTreatmentHistory(logs.filter((l) => l.detectionId === selectedDetection.id));
      } catch {
        if (!cancelled) {
          setReferenceTreatments([]);
          setDetailTreatmentHistory([]);
        }
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [detailActive, selectedDetection, resolvedFarmId]);

  const applyDetectionUpdate = async (input: UpdatePestDetectionInput) => {
    if (!resolvedFarmId || !selectedDetection) return;
    try {
      const updated = await updatePestDetection(resolvedFarmId, selectedDetection.plotId, selectedDetection.id, input);
      setSelectedDetection(updated);
      setDetections((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    } catch (err) {
      appAlert(
        t('farmer.pestManagement.alert.couldNotUpdateTitle'),
        formatErrorMessage(err, t('farmer.pestManagement.error.tryAgain')),
        undefined,
        { tone: 'error' },
      );
    }
  };

  const activeCount = detections.filter((d) => d.status === 'Ongoing' || d.status === 'Recurring').length;
  const resolvedCount = detections.filter((d) => d.status === 'Resolved').length;
  const filteredDetections = detections.filter((d) => {
    if (filterTab === 'All') return true;
    return d.status === filterTab;
  });

  return {
    farms,
    currentFarm,
    resolvedFarmId,
    selectFarm,
    farmPlotIds,
    plotNames,
    contextLoading,
    contextError,
    nextTreatmentLabel,
    selectedDetection,
    setSelectedDetection,
    detections,
    setDetections,
    detectionsLoading,
    detectionsError,
    filterTab,
    setFilterTab,
    referenceTreatments,
    detailTreatmentHistory,
    detailLoading,
    applyDetectionUpdate,
    activeCount,
    resolvedCount,
    filteredDetections,
  };
}

export type PestDetectionsState = ReturnType<typeof usePestDetections>;
