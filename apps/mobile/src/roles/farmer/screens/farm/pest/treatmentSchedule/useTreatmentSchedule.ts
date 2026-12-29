import { useCallback, useEffect, useReducer } from 'react';

import { formatErrorMessage } from '../../../../../../shell/api/client';
import { getFarms, getPlots } from '../../../../api/farms';
import {
  createPestTreatmentReminder,
  listPestDetections,
  listPestTreatmentReminders,
  updatePestTreatmentReminder,
  type CreatePestTreatmentReminderInput,
  type PestTreatmentReminder,
} from '../../../../api/pest';
import { defaultSoilFarmId } from '../../soil/soilFarmChoice';
import { formatDisplayDate, formatIsoDisplay, toIsoDate } from './dateUtils';
import { ts } from './i18n';
import { initialScheduleState, scheduleReducer, type ScheduleState } from './scheduleReducer';
import { appAlert } from '@tohfa/mobile-ui';

/** Soonest first: the order the API already uses inside one zone. */
function soonestFirst(a: PestTreatmentReminder, b: PestTreatmentReminder): number {
  if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
  return a.createdAt.localeCompare(b.createdAt);
}

/**
 * Treatment Schedule for one farm. The farm is the one the hub hands over, else
 * (opened directly) the primary farm, else the first -- the soil hub's rule,
 * never a blind farms[0]. The reminders and the Linked Detection picker cover
 * EVERY zone of that farm (they used to read only its first zone); each reminder
 * is updated on its own zone, and a new one is saved on the zone of the
 * detection it is linked to (or the farm's only zone).
 */
export function useTreatmentSchedule(farmId: string | undefined) {
  const [state, dispatch] = useReducer(scheduleReducer, undefined, () => initialScheduleState(farmId));
  const { resolvedFarmId, farmPlotIds } = state;

  const patch = useCallback((p: Partial<ScheduleState>) => dispatch({ type: 'patch', patch: p }), []);

  // The farm (when not threaded down from the hub) and all of its zones.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      patch({ contextLoading: true, contextError: null });
      try {
        let fid = farmId;
        if (!fid) {
          const farms = await getFarms();
          fid = defaultSoilFarmId(farms) || undefined;
        }
        if (!fid) {
          if (!cancelled) patch({ contextError: ts('farmer.treatmentSchedule.error.noFarm') });
          return;
        }
        const plots = await getPlots(fid);
        if (plots.length === 0) {
          if (!cancelled) patch({ contextError: ts('farmer.treatmentSchedule.error.noZone') });
          return;
        }
        if (!cancelled) patch({ resolvedFarmId: fid, farmPlotIds: plots.map((p) => p.id) });
      } catch (err) {
        if (!cancelled) {
          patch({ contextError: formatErrorMessage(err, ts('farmer.pestManagement.error.loadFarm')) });
        }
      } finally {
        if (!cancelled) patch({ contextLoading: false });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [farmId, patch]);

  // One request per zone, merged. A failed zone fails the list: a shorter list
  // would read as "nothing scheduled there".
  const loadReminders = useCallback(async () => {
    if (!resolvedFarmId || farmPlotIds.length === 0) return;
    patch({ remindersLoading: true, remindersError: null });
    try {
      const perZone = await Promise.all(farmPlotIds.map((pid) => listPestTreatmentReminders(resolvedFarmId, pid)));
      patch({ reminders: perZone.flat().sort(soonestFirst) });
    } catch (err) {
      patch({ remindersError: formatErrorMessage(err, ts('farmer.treatmentSchedule.error.loadReminders')) });
    } finally {
      patch({ remindersLoading: false });
    }
  }, [resolvedFarmId, farmPlotIds, patch]);

  useEffect(() => {
    void loadReminders();
  }, [loadReminders]);

  // Live pest detections of every zone, for the "Linked Detection" picker.
  useEffect(() => {
    if (!resolvedFarmId || farmPlotIds.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const perZone = await Promise.all(farmPlotIds.map((pid) => listPestDetections(resolvedFarmId, pid)));
        if (!cancelled) patch({ detections: perZone.flat() });
      } catch {
        // Non-fatal -- the picker just offers "None" if detections can't be fetched.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [resolvedFarmId, farmPlotIds, patch]);

  const linkedDetection = state.linkedDetectionId
    ? state.detections.find((d) => d.id === state.linkedDetectionId) ?? null
    : null;

  const linkedDetectionLabel = linkedDetection
    ? ts('farmer.treatmentSchedule.detection.label', {
        pest: linkedDetection.pestName,
        date: formatIsoDisplay(linkedDetection.detectedOn),
      })
    : ts('farmer.treatmentSchedule.detection.none');

  const handleSaveReminder = async () => {
    if (!state.treatmentName.trim()) {
      appAlert(
        ts('farmer.logPestTreatment.alert.requiredTitle'),
        ts('farmer.treatmentSchedule.alert.enterName'),
        undefined,
        { tone: 'error' },
      );
      return;
    }
    // A reminder lives on one zone, never a guessed one: the zone of the
    // detection it is linked to, else the farm's only zone. A farm with several
    // zones has no zone picker in this design, so the farmer is asked to link
    // the detection the treatment is for. (The Add button is disabled until the
    // farm and its zones have loaded, so there is no save-time race to resolve.)
    if (!resolvedFarmId || farmPlotIds.length === 0) {
      appAlert(
        ts('farmer.pestManagement.alert.noFarmTitle'),
        ts('farmer.treatmentSchedule.alert.noFarmMessage'),
        undefined,
        { tone: 'error' },
      );
      return;
    }
    const savePlotId = linkedDetection ? linkedDetection.plotId : farmPlotIds.length === 1 ? farmPlotIds[0] : undefined;
    if (!savePlotId) {
      appAlert(
        ts('farmer.treatmentSchedule.alert.linkDetectionTitle'),
        ts('farmer.treatmentSchedule.alert.linkDetectionMessage'),
        undefined,
        { tone: 'error' },
      );
      return;
    }
    patch({ saving: true, saveError: null });
    try {

      // Payload values are API enums / user text, independent of locale.
      const body: CreatePestTreatmentReminderInput = {
        title: state.treatmentName.trim(),
        dueDate: toIsoDate(state.calDate),
        repeatInterval: state.repeatOption,
        ...(linkedDetection ? { detectionId: linkedDetection.id, targetPest: linkedDetection.pestName } : {}),
        ...(state.notes.trim() ? { notes: state.notes.trim() } : {}),
      };
      const created = await createPestTreatmentReminder(resolvedFarmId, savePlotId, body);
      dispatch({ type: 'savedReminder', reminder: created });
    } catch (err) {
      patch({ saveError: formatErrorMessage(err, ts('farmer.treatmentSchedule.error.saveFailed')) });
    } finally {
      patch({ saving: false });
    }
  };

  const handleToggleReminderStatus = async (reminder: PestTreatmentReminder) => {
    if (!resolvedFarmId) return;
    const nextStatus = reminder.status === 'Upcoming' ? 'Completed' : 'Upcoming';
    try {
      // On the reminder's own zone (the list mixes every zone of the farm).
      const updated = await updatePestTreatmentReminder(resolvedFarmId, reminder.plotId, reminder.id, {
        status: nextStatus,
      });
      dispatch({ type: 'replaceReminder', reminder: updated });
      // The toggle moves the reminder to the other tab -- it can otherwise
      // look identical to the item being deleted. Confirm what happened and
      // where to find it, rather than leaving this silent.
      appAlert(
        nextStatus === 'Completed'
          ? ts('farmer.treatmentSchedule.alert.markedCompleteTitle')
          : ts('farmer.treatmentSchedule.alert.movedUpcomingTitle'),
        nextStatus === 'Completed'
          ? ts('farmer.treatmentSchedule.alert.nowCompleted', { title: updated.title })
          : ts('farmer.treatmentSchedule.alert.nowUpcoming', { title: updated.title }),
        undefined,
        { tone: 'success' },
      );
    } catch (err) {
      appAlert(
        ts('farmer.pestManagement.alert.couldNotUpdateTitle'),
        formatErrorMessage(err, ts('farmer.pestManagement.error.tryAgain')),
        undefined,
        { tone: 'error' },
      );
    }
  };

  const handleApplyDate = () => {
    patch({ scheduledDate: formatDisplayDate(state.calDate), isCalendarOpen: false });
  };

  return {
    state,
    patch,
    dispatch,
    linkedDetectionLabel,
    handleSaveReminder,
    handleToggleReminderStatus,
    handleApplyDate,
  };
}
