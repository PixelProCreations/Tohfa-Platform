import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import { BackHandler } from 'react-native';
import DocumentPicker from '../../../../native/documentPicker';
import { formatErrorMessage } from '../../../../../../shell/api/client';
import { getFarms, getPlots } from '../../../../api/farms';
import {
  createPestTreatmentLog,
  listPestLibrary,
  listPestTreatmentGuides,
  uploadPestPhoto,
  type CreatePestTreatmentLogInput,
  type PestCategory,
  type PestLibraryEntry,
  type PestSeverity,
  type PestTreatmentGuide,
  type PestTreatmentLog,
} from '../../../../api/pest';
import { IN_GROUND_CROP_STATUSES, useActiveCropItems, type CropItem } from '../../crops/cropItems';
import {
  CATEGORIES,
  SEVERITIES,
  addDaysDisplay,
  isoDateAfterDays,
  todayIso,
  tr,
  treatmentOptionsFor,
} from './constants';
import { useFieldValidation } from '../../../../utils/validation';
import { PEST_TREATMENT_FIELD_ORDER, PEST_TREATMENT_RULES } from './validation';
import { appAlert } from '@tohfa/mobile-ui';

export type PestPhoto = { uri: string; name: string; type: string };
export type ModalKind = 'crop' | 'pest' | 'type' | 'severity' | 'treatment';

export interface LogPestTreatmentFormState {
  selectedCrop: CropItem | null;
  // Farm/zone context this treatment log is actually saved against.
  resolvedFarmId: string;
  resolvedPlotId: string;
  contextLoading: boolean;
  contextError: string | null;
  pestOptions: PestLibraryEntry[];
  pestOptionsLoading: boolean;
  pestOptionsError: string | null;
  selectedPest: PestLibraryEntry | null;
  /** The selected pest's admin treatment guides (titles feed the treatment picker). */
  guides: PestTreatmentGuide[];
  guidesLoading: boolean;
  guidesError: string | null;
  category: PestCategory;
  severity: PestSeverity;
  treatment: string;
  intervalDays: string;
  phiDays: string;
  photo: PestPhoto | null;
  saving: boolean;
  saveError: string | null;
  /** Only one picker modal is ever open at a time. */
  openModal: ModalKind | null;
}

type Action =
  | { type: 'selectCrop'; crop: CropItem }
  | { type: 'defaultCrop'; crop: CropItem }
  | { type: 'contextStart' }
  | { type: 'contextFailed'; message: string }
  | { type: 'contextResolved'; farmId: string; plotId: string }
  | { type: 'contextDone' }
  | { type: 'pestOptionsStart' }
  | { type: 'pestOptionsLoaded'; items: PestLibraryEntry[] }
  | { type: 'pestOptionsFailed'; message: string }
  | { type: 'pestOptionsDone' }
  | { type: 'selectPest'; pest: PestLibraryEntry }
  | { type: 'guidesStart' }
  | { type: 'guidesLoaded'; pestId: string; guides: PestTreatmentGuide[] }
  | { type: 'guidesFailed'; pestId: string; message: string }
  | { type: 'setCategory'; category: PestCategory }
  | { type: 'setSeverity'; severity: PestSeverity }
  | { type: 'setTreatment'; treatment: string }
  | { type: 'setIntervalDays'; value: string }
  | { type: 'setPhiDays'; value: string }
  | { type: 'setPhoto'; photo: PestPhoto | null }
  | { type: 'saveStart' }
  | { type: 'saveFailed'; message: string }
  | { type: 'saveDone' }
  | { type: 'open'; modal: ModalKind }
  | { type: 'close' };

function pestDefaults(
  pest: PestLibraryEntry,
): Pick<LogPestTreatmentFormState, 'category' | 'severity' | 'treatment' | 'intervalDays' | 'phiDays'> {
  return {
    category: CATEGORIES.includes(pest.category as PestCategory) ? (pest.category as PestCategory) : 'Pest',
    severity: SEVERITIES.includes(pest.riskLevel as PestSeverity) ? (pest.riskLevel as PestSeverity) : 'Medium',
    // The library's recommended treatment pre-fills the field; with none it
    // starts empty and the farmer picks from the pest's own treatments.
    treatment: pest.recommendedTreatment ?? '',
    intervalDays: pest.intervalDays != null ? String(pest.intervalDays) : '',
    phiDays: pest.phiDays != null ? String(pest.phiDays) : '',
  };
}

function reducer(state: LogPestTreatmentFormState, action: Action): LogPestTreatmentFormState {
  switch (action.type) {
    case 'selectCrop':
      return { ...state, selectedCrop: action.crop, openModal: null };
    case 'defaultCrop':
      return { ...state, selectedCrop: action.crop };
    case 'contextStart':
      // The old target is dropped until the new one is known, so a save can
      // never go to the previous crop's zone while the lookup is in flight.
      return { ...state, resolvedFarmId: '', resolvedPlotId: '', contextLoading: true, contextError: null };
    case 'contextFailed':
      return { ...state, contextError: action.message };
    case 'contextResolved':
      return { ...state, resolvedFarmId: action.farmId, resolvedPlotId: action.plotId };
    case 'contextDone':
      return { ...state, contextLoading: false };
    case 'pestOptionsStart':
      return { ...state, pestOptionsLoading: true, pestOptionsError: null };
    case 'pestOptionsLoaded': {
      const prev = state.selectedPest;
      if (prev && action.items.some((i) => i.id === prev.id)) {
        return { ...state, pestOptions: action.items };
      }
      const first = action.items[0];
      return first
        ? { ...state, pestOptions: action.items, selectedPest: first, ...pestDefaults(first) }
        : { ...state, pestOptions: action.items, selectedPest: null };
    }
    case 'pestOptionsFailed':
      return { ...state, pestOptionsError: action.message };
    case 'pestOptionsDone':
      return { ...state, pestOptionsLoading: false };
    case 'selectPest':
      return { ...state, selectedPest: action.pest, ...pestDefaults(action.pest), openModal: null };
    case 'guidesStart':
      return { ...state, guides: [], guidesLoading: true, guidesError: null };
    case 'guidesLoaded':
      // A late answer for a pest that is no longer selected is ignored.
      return state.selectedPest?.id === action.pestId
        ? { ...state, guides: action.guides, guidesLoading: false, guidesError: null }
        : state;
    case 'guidesFailed':
      return state.selectedPest?.id === action.pestId
        ? { ...state, guides: [], guidesLoading: false, guidesError: action.message }
        : state;
    case 'setCategory':
      return { ...state, category: action.category, openModal: null };
    case 'setSeverity':
      return { ...state, severity: action.severity, openModal: null };
    case 'setTreatment':
      return { ...state, treatment: action.treatment, openModal: null };
    case 'setIntervalDays':
      return { ...state, intervalDays: action.value };
    case 'setPhiDays':
      return { ...state, phiDays: action.value };
    case 'setPhoto':
      return { ...state, photo: action.photo };
    case 'saveStart':
      return { ...state, saving: true, saveError: null };
    case 'saveFailed':
      return { ...state, saveError: action.message };
    case 'saveDone':
      return { ...state, saving: false };
    case 'open':
      return { ...state, openModal: action.modal };
    case 'close':
      return { ...state, openModal: null };
  }
}

/**
 * The farm that owns a zone, looked up on the farmer's own farms (a farmer can
 * have land in several places, so the zone's farm is not "the first farm").
 * Null when none of the farmer's farms has that zone. Also used by Report New
 * Detection (pestManagement/useReportForm.ts) for the same reason.
 */
export async function findFarmOwningPlot(plotIdToFind: string): Promise<string | null> {
  const farms = await getFarms();
  for (const farm of farms) {
    const plots = await getPlots(farm.id);
    if (plots.some((p) => p.id === plotIdToFind)) return farm.id;
  }
  return null;
}

export interface UseLogPestTreatmentFormArgs {
  crop: CropItem | null | undefined;
  farmId: string | undefined;
  plotId: string | undefined;
  onBack: (() => void) | undefined;
  onSave: ((data?: PestTreatmentLog) => void) | undefined;
}

export function useLogPestTreatmentForm({ crop, farmId, plotId, onBack, onSave }: UseLogPestTreatmentFormArgs) {
  const [state, dispatch] = useReducer(reducer, undefined, (): LogPestTreatmentFormState => ({
    selectedCrop: crop ?? null,
    resolvedFarmId: farmId ?? '',
    resolvedPlotId: plotId ?? '',
    contextLoading: true,
    contextError: null,
    pestOptions: [],
    pestOptionsLoading: true,
    pestOptionsError: null,
    selectedPest: null,
    guides: [],
    guidesLoading: false,
    guidesError: null,
    category: 'Disease',
    severity: 'Low',
    treatment: '',
    intervalDays: '',
    phiDays: '',
    photo: null,
    saving: false,
    saveError: null,
    openModal: null,
  }));

  const fieldValues = useMemo(
    () => ({ intervalDays: state.intervalDays, phiDays: state.phiDays }),
    [state.intervalDays, state.phiDays],
  );
  const validation = useFieldValidation({
    values: fieldValues,
    rules: PEST_TREATMENT_RULES,
    order: PEST_TREATMENT_FIELD_ORDER,
  });

  // Hardware back button for Android
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (onBack) {
        onBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [onBack]);

  // Selected crop -- picked from the farmer's real GROWING crops (cropItems.ts):
  // a treatment is applied to a crop in the ground, and a PLANNED crop is not
  // planted yet (BR-254). The treatment is saved on THIS crop's zone, and its
  // id goes out as `farmCropId` so the server checks the crop is on that zone.
  const { items: cropOptions, loading: cropsLoading } = useActiveCropItems({ statuses: IN_GROUND_CROP_STATUSES });
  const { selectedCrop } = state;
  useEffect(() => {
    if (selectedCrop) return;
    // Opened for a zone (a reminder's "Log now"): only a crop on that zone is
    // preselected. A crop on another zone would silently move the treatment.
    const fallback = plotId ? cropOptions.find((c) => c.plotId === plotId) : cropOptions[0];
    if (fallback) dispatch({ type: 'defaultCrop', crop: fallback });
  }, [cropOptions, selectedCrop, plotId]);

  // Where the treatment is saved. Its interval and pre-harvest wait (PHI) are
  // on the same record, so they feed pre-harvest safety for exactly this zone.
  // It is never guessed: no "first farm / first zone" fallback.
  //  - a crop with a known zone  -> that zone, on the farm that owns it;
  //  - no crop, opened for a zone -> that zone (the reminder's own zone);
  //  - otherwise nothing, and Save asks the farmer to choose a crop.
  const cropPlotId = selectedCrop?.plotId;
  const hasCrop = selectedCrop !== null;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      dispatch({ type: 'contextStart' });
      try {
        if (cropPlotId) {
          const fid = farmId && plotId === cropPlotId ? farmId : await findFarmOwningPlot(cropPlotId);
          if (cancelled) return;
          if (fid) dispatch({ type: 'contextResolved', farmId: fid, plotId: cropPlotId });
          else dispatch({ type: 'contextFailed', message: tr('error.cropZoneNotFound') });
        } else if (!hasCrop && farmId && plotId) {
          dispatch({ type: 'contextResolved', farmId, plotId });
        }
      } catch (err) {
        if (!cancelled) dispatch({ type: 'contextFailed', message: formatErrorMessage(err, tr('error.loadFarm')) });
      } finally {
        if (!cancelled) dispatch({ type: 'contextDone' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cropPlotId, hasCrop, farmId, plotId]);

  // Pest / disease options, filtered to the selected crop -- listPestLibrary's
  // `crop` query already does a case-insensitive exact match against the
  // library's crops array, so no further client-side filtering is needed.
  const selectedCropName = selectedCrop?.name;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      dispatch({ type: 'pestOptionsStart' });
      try {
        const items = await listPestLibrary(selectedCropName ? { crop: selectedCropName } : undefined);
        if (cancelled) return;
        dispatch({ type: 'pestOptionsLoaded', items });
      } catch (err) {
        if (!cancelled) {
          dispatch({ type: 'pestOptionsFailed', message: formatErrorMessage(err, tr('error.loadPestLibrary')) });
        }
      } finally {
        if (!cancelled) dispatch({ type: 'pestOptionsDone' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedCropName]);

  // The selected pest's treatment guides (admin content, BR-309), re-fetched
  // when the pest changes or on Retry.
  const selectedPestId = state.selectedPest?.id;
  const [guidesReload, setGuidesReload] = useState(0);
  const retryGuides = useCallback(() => setGuidesReload((n) => n + 1), []);
  useEffect(() => {
    if (!selectedPestId) return undefined;
    let cancelled = false;
    dispatch({ type: 'guidesStart' });
    listPestTreatmentGuides(selectedPestId)
      .then((guides) => {
        if (!cancelled) dispatch({ type: 'guidesLoaded', pestId: selectedPestId, guides });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          dispatch({
            type: 'guidesFailed',
            pestId: selectedPestId,
            message: formatErrorMessage(err, tr('treatment.loadError')),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPestId, guidesReload]);

  const treatmentOptions = useMemo(
    () => treatmentOptionsFor(state.selectedPest, state.guides),
    [state.selectedPest, state.guides],
  );

  const handlePickPhoto = useCallback(async () => {
    try {
      const picked = await DocumentPicker.pickSingle({
        type: [DocumentPicker.types.images],
        copyTo: 'cachesDirectory',
      });
      dispatch({
        type: 'setPhoto',
        photo: {
          uri: picked.fileCopyUri ?? picked.uri,
          name: picked.name ?? 'pest_photo.jpg',
          type: picked.type ?? 'image/jpeg',
        },
      });
    } catch (err) {
      if (!DocumentPicker.isCancel(err)) {
        appAlert(tr('alert.photoFailedTitle'), formatErrorMessage(err, tr('error.tryAgain')), undefined, { tone: 'error' });
      }
    }
  }, []);

  const handleSave = async () => {
    if (!validation.validateAll().valid) return;
    const {
      selectedCrop: crop,
      selectedPest,
      resolvedFarmId,
      resolvedPlotId,
      contextLoading,
      photo,
      intervalDays,
      phiDays,
      category,
      severity,
      treatment,
    } = state;
    // A chosen crop whose zone is not known, or no crop and no zone at all:
    // the farmer picks a crop (whose zone is known) rather than the app guessing.
    if ((crop !== null && !crop.plotId) || (crop === null && !resolvedPlotId && !contextLoading)) {
      appAlert(tr('alert.requiredTitle'), tr('alert.selectCropZone'), undefined, { tone: 'error' });
      dispatch({ type: 'open', modal: 'crop' });
      return;
    }
    if (!selectedPest) {
      appAlert(tr('alert.requiredTitle'), tr('alert.selectPest'), undefined, { tone: 'error' });
      return;
    }
    if (!treatment.trim()) {
      appAlert(tr('alert.requiredTitle'), tr('alert.selectTreatment'), undefined, { tone: 'error' });
      return;
    }
    if (!resolvedFarmId || !resolvedPlotId) {
      appAlert(tr('alert.notReadyTitle'), tr('alert.notReadyMessage'), undefined, { tone: 'error' });
      return;
    }

    dispatch({ type: 'saveStart' });
    try {
      let photoUploadId: string | undefined;
      let photoFailed = false;
      if (photo) {
        try {
          const uploaded = await uploadPestPhoto(photo.uri, photo.name, photo.type);
          photoUploadId = uploaded.uploadId;
        } catch {
          // Non-fatal: the treatment log itself is still worth saving. But the
          // farmer is told the photo is not on it (see the alert below), rather
          // than "saved successfully" for a record missing what they attached.
          photoFailed = true;
        }
      }

      const intervalNum = intervalDays.trim() ? Number(intervalDays) : undefined;
      const phiNum = phiDays.trim() ? Number(phiDays) : undefined;

      const body: CreatePestTreatmentLogInput = {
        // Only when the crop is on the zone being saved to (always so for a
        // crop with a known zone; the server rejects a crop on another zone).
        ...(crop?.plotId && crop.plotId === resolvedPlotId ? { farmCropId: crop.id } : {}),
        pestLibraryId: selectedPest.id,
        pestName: selectedPest.name,
        category,
        severity,
        treatment,
        appliedOn: todayIso(),
        ...(intervalNum !== undefined && !Number.isNaN(intervalNum) ? { intervalDays: intervalNum } : {}),
        ...(phiNum !== undefined && !Number.isNaN(phiNum) ? { phiDays: phiNum } : {}),
        ...(intervalNum ? { nextApplicationDate: isoDateAfterDays(intervalNum) } : {}),
        ...(photoUploadId ? { photoUploadId } : {}),
      };

      const created = await createPestTreatmentLog(resolvedFarmId, resolvedPlotId, body);

      appAlert(
        tr('alert.loggedTitle'),
        tr(photoFailed ? 'alert.loggedNoPhotoMessage' : 'alert.loggedMessage', { treatment, pest: selectedPest.name }),
        [
          {
            text: tr('alert.ok'),
            onPress: () => {
              if (onSave) {
                onSave(created);
              } else if (onBack) {
                onBack();
              }
            },
          },
        ],
        { tone: photoFailed ? 'warning' : 'success' },
      );
    } catch (err) {
      dispatch({ type: 'saveFailed', message: formatErrorMessage(err, tr('error.saveFailed')) });
    } finally {
      dispatch({ type: 'saveDone' });
    }
  };

  const nextDateDisplay =
    state.intervalDays.trim() && !Number.isNaN(Number(state.intervalDays))
      ? addDaysDisplay(Number(state.intervalDays))
      : addDaysDisplay(0);

  return {
    state,
    dispatch,
    validation,
    cropOptions,
    cropsLoading,
    treatmentOptions,
    retryGuides,
    handlePickPhoto,
    handleSave,
    nextDateDisplay,
  };
}
