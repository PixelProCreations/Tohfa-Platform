import { useEffect, useMemo, useState } from 'react';

import DocumentPicker from '../../../../native/documentPicker';
import { t } from '../../../../../../i18n/farmer';
import { formatErrorMessage } from '../../../../../../shell/api/client';
import {
  createPestDetection,
  listPestLibrary,
  uploadPestPhoto,
  type CreatePestDetectionInput,
  type PestDetection,
  type PestLibraryEntry,
} from '../../../../api/pest';
import { IN_GROUND_CROP_STATUSES, cropDisplayTitle, useActiveCropItems, type CropItem } from '../../crops/cropItems';
import { findFarmOwningPlot } from '../logPestTreatment/useLogPestTreatmentForm';
import { formatDisplayDate, toIsoDate, todayInKolkataDate } from './dateUtils';
import { appAlert } from '@tohfa/mobile-ui';

// The "Crop / Zone" picker lists the farmer's REAL growing crops (the same list
// the Log Pest Treatment and Log Fertigation pickers use) on ALL their farms,
// each shown with the zone it is planted in. It used to be a fixed list of five
// invented crop/zone strings.
//
// Where the detection is saved -- never guessed, no "first farm / first zone":
//  - a real crop  -> that crop's own zone, on the farm that owns the zone (the
//    hub's farm when the zone is one of its zones, else looked up on the
//    farmer's farms), with the crop's id as `farmCropId` (the server checks the
//    crop is on that zone). A crop whose zone is not on any of the farmer's
//    farms is refused rather than moved to another zone;
//  - no real crop (the farmer has no growing crop, or the list did not load:
//    the field becomes a free-text crop name) -> the hub's farm, on its only
//    zone. A farm with several zones has no zone picker in this design, so the
//    farmer is told to add the crop and report on it instead.
// The crop name always goes as `cropLabel`.

/** "Carrot — Nantes, Zone A": how a real crop reads in the Crop / Zone field. */
export function cropZoneLabel(crop: CropItem): string {
  return t('farmer.pestManagement.report.cropZoneOption', {
    crop: cropDisplayTitle(crop.name, crop.variety),
    zone: crop.zone,
  });
}

export type PestSeverity = 'Low' | 'Medium' | 'High';

interface UseReportFormArgs {
  /** The farm the hub shows ('' until it has loaded). */
  farmId: string;
  /** That farm's zones. */
  farmPlotIds: readonly string[];
  /**
   * Called after a detection is created, before the form resets, with the farm
   * it was saved on (a crop on another farm's zone saves there, not on the hub's farm).
   */
  onCreated: (created: PestDetection, savedFarmId: string) => void;
}

/** State + handlers for the "Report New Detection" modal and its calendar overlay. */
export function useReportForm({ farmId, farmPlotIds, onCreated }: UseReportFormArgs) {
  const [isReportModalVisible, setIsReportModalVisible] = useState(false);
  // GROWING crops only: a pest is seen on a crop in the ground, and a PLANNED
  // crop is not planted yet (BR-254: its first milestone starts it growing).
  const { items: cropOptions, loading: cropsLoading } = useActiveCropItems({ statuses: IN_GROUND_CROP_STATUSES });
  const [selectedCropId, setSelectedCropId] = useState<string | undefined>(undefined);
  // Only used when there is no real crop to pick (see the comment at the top).
  const [freeTextCrop, setFreeTextCrop] = useState('');
  const [isCropPickerOpen, setIsCropPickerOpen] = useState(false);
  const [newPestType, setNewPestType] = useState('');
  const [selectedPestLibraryId, setSelectedPestLibraryId] = useState<string | undefined>(undefined);
  const [pestSuggestions, setPestSuggestions] = useState<PestLibraryEntry[]>([]);
  const [isPestSuggestionsOpen, setIsPestSuggestionsOpen] = useState(false);
  const [newSeverity, setNewSeverity] = useState<PestSeverity>('Low');
  // Defaults to today (India time), shown the way the calendar's Apply shows it.
  const [initialDate] = useState<Date>(() => todayInKolkataDate());
  const [newDate, setNewDate] = useState(() => formatDisplayDate(initialDate));
  const [newNotes, setNewNotes] = useState('');
  const [newPhoto, setNewPhoto] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [savingDetection, setSavingDetection] = useState(false);
  const [saveDetectionError, setSaveDetectionError] = useState<string | null>(null);

  // Calendar Modal for Date Detected
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [calendarDate, setCalendarDate] = useState<Date>(initialDate);
  const [calendarYear, setCalendarYear] = useState<number>(initialDate.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(initialDate.getMonth());
  const [isYearPickerOpen, setIsYearPickerOpen] = useState(false);

  // Default to the first real crop once the list loads (never a sample one).
  useEffect(() => {
    if (!selectedCropId && cropOptions[0]) setSelectedCropId(cropOptions[0].id);
  }, [cropOptions, selectedCropId]);

  const selectedCrop = useMemo(
    () => cropOptions.find((c) => c.id === selectedCropId) ?? null,
    [cropOptions, selectedCropId],
  );
  /** True when there is no real crop to pick: the field takes a typed crop name instead. */
  const isFreeTextCrop = !cropsLoading && cropOptions.length === 0;
  /** What the field (and the modal subtitle) shows. */
  const newCropZone = selectedCrop ? cropZoneLabel(selectedCrop) : freeTextCrop;

  const handleSelectCrop = (id: string) => {
    setSelectedCropId(id);
    setIsCropPickerOpen(false);
  };

  // Live search against the pest library as the farmer types in "Pest Type"
  // (the field already carried a search icon + "Chosen manually from the
  // Pest Library" copy in the original mock, but was never wired to a real
  // suggestion list). Debounced so quick typing doesn't fire a query per
  // keystroke. A free-text pest not in the library is still accepted --
  // `selectedPestLibraryId` just stays unset, matching the "no
  // auto-detection" disclaimer's own point that this is farmer-driven, not
  // enforced.
  useEffect(() => {
    if (selectedPestLibraryId) return; // just picked one; don't re-search it
    const query = newPestType.trim();
    if (query.length < 2) {
      setPestSuggestions([]);
      setIsPestSuggestionsOpen(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const results = await listPestLibrary({ q: query });
          if (!cancelled) {
            setPestSuggestions(results);
            setIsPestSuggestionsOpen(results.length > 0);
          }
        } catch {
          if (!cancelled) {
            setPestSuggestions([]);
            setIsPestSuggestionsOpen(false);
          }
        }
      })();
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [newPestType, selectedPestLibraryId]);

  const handleSelectPestSuggestion = (entry: PestLibraryEntry) => {
    setNewPestType(entry.name);
    setSelectedPestLibraryId(entry.id);
    setIsPestSuggestionsOpen(false);
  };

  const handlePestTypeChange = (text: string) => {
    setNewPestType(text);
    setSelectedPestLibraryId(undefined);
  };

  const handlePestTypeFocus = () => {
    if (pestSuggestions.length > 0 && !selectedPestLibraryId) setIsPestSuggestionsOpen(true);
  };

  const handlePickPhoto = async () => {
    try {
      const picked = await DocumentPicker.pickSingle({
        type: [DocumentPicker.types.images],
        copyTo: 'cachesDirectory',
      });
      setNewPhoto({
        uri: picked.fileCopyUri ?? picked.uri,
        name: picked.name ?? 'pest_photo.jpg',
        type: picked.type ?? 'image/jpeg',
      });
    } catch (err) {
      if (!DocumentPicker.isCancel(err)) {
        appAlert(
          t('farmer.pestManagement.alert.attachPhotoTitle'),
          formatErrorMessage(err, t('farmer.pestManagement.error.tryAgain')),
          undefined,
          { tone: 'error' },
        );
      }
    }
  };

  const handleSaveDetection = async () => {
    if (!newPestType.trim()) {
      appAlert(t('farmer.pestManagement.alert.requiredTitle'), t('farmer.pestManagement.alert.requiredMessage'), undefined, { tone: 'error' });
      return;
    }
    setSavingDetection(true);
    setSaveDetectionError(null);
    try {
      // Where it is saved: see the comment at the top of this file.
      let saveFarmId: string;
      let savePlotId: string;
      if (selectedCrop) {
        const cropPlotId = selectedCrop.plotId;
        const ownerFarmId = !cropPlotId
          ? null
          : farmId && farmPlotIds.includes(cropPlotId)
            ? farmId
            : await findFarmOwningPlot(cropPlotId);
        if (!cropPlotId || !ownerFarmId) {
          setSaveDetectionError(t('farmer.pestManagement.error.cropZoneNotFound'));
          return;
        }
        saveFarmId = ownerFarmId;
        savePlotId = cropPlotId;
      } else {
        const onlyPlotId = farmPlotIds.length === 1 ? farmPlotIds[0] : undefined;
        if (!farmId || farmPlotIds.length === 0) {
          appAlert(t('farmer.pestManagement.alert.noFarmTitle'), t('farmer.pestManagement.alert.noFarmMessage'), undefined, { tone: 'error' });
          return;
        }
        if (!onlyPlotId) {
          appAlert(
            t('farmer.pestManagement.alert.zoneUnknownTitle'),
            t('farmer.pestManagement.alert.zoneUnknownMessage'),
            undefined,
            { tone: 'error' },
          );
          return;
        }
        saveFarmId = farmId;
        savePlotId = onlyPlotId;
      }

      let photoUploadId: string | undefined;
      let photoFailed = false;
      if (newPhoto) {
        try {
          const uploaded = await uploadPestPhoto(newPhoto.uri, newPhoto.name, newPhoto.type);
          photoUploadId = uploaded.uploadId;
        } catch {
          // Non-fatal: the detection itself is still worth logging. But the
          // farmer is told the photo is not on it (see the alert below), rather
          // than "logged successfully" for a record missing what they attached.
          photoFailed = true;
        }
      }

      // A real crop is always on the zone it is saved on, so its id always goes.
      const cropLabel = selectedCrop ? selectedCrop.name : freeTextCrop.trim();
      const farmCropId = selectedCrop ? selectedCrop.id : undefined;
      const body: CreatePestDetectionInput = {
        pestName: newPestType.trim(),
        ...(selectedPestLibraryId ? { pestLibraryId: selectedPestLibraryId } : {}),
        ...(farmCropId ? { farmCropId } : {}),
        ...(cropLabel ? { cropLabel } : {}),
        severity: newSeverity,
        detectedOn: toIsoDate(calendarDate),
        ...(newNotes.trim() ? { notes: newNotes.trim() } : {}),
        ...(photoUploadId ? { photoUploadId } : {}),
      };
      const created = await createPestDetection(saveFarmId, savePlotId, body);

      onCreated(created, saveFarmId);
      setIsReportModalVisible(false);
      setNewPestType('');
      setSelectedPestLibraryId(undefined);
      setPestSuggestions([]);
      setIsPestSuggestionsOpen(false);
      setNewNotes('');
      setNewPhoto(null);
      appAlert(
        t('farmer.pestManagement.alert.reportedTitle'),
        t(
          photoFailed ? 'farmer.pestManagement.alert.reportedNoPhotoMessage' : 'farmer.pestManagement.alert.reportedMessage',
          { pest: created.pestName },
        ),
        undefined,
        { tone: photoFailed ? 'warning' : 'success' },
      );
    } catch (err) {
      setSaveDetectionError(formatErrorMessage(err, t('farmer.pestManagement.error.saveDetection')));
    } finally {
      setSavingDetection(false);
    }
  };

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      setCalendarMonth(11);
      setCalendarYear((y) => y - 1);
    } else {
      setCalendarMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      setCalendarMonth(0);
      setCalendarYear((y) => y + 1);
    } else {
      setCalendarMonth((m) => m + 1);
    }
  };

  const handleApplyCalendarDate = () => {
    setNewDate(formatDisplayDate(calendarDate));
    setIsCalendarOpen(false);
  };

  const handleSelectYear = (y: number) => {
    setCalendarYear(y);
    setCalendarDate(
      new Date(y, calendarMonth, Math.min(calendarDate.getDate(), new Date(y, calendarMonth + 1, 0).getDate())),
    );
    setIsYearPickerOpen(false);
  };

  return {
    isReportModalVisible,
    setIsReportModalVisible,
    newCropZone,
    cropOptions,
    cropsLoading,
    selectedCropId,
    handleSelectCrop,
    isFreeTextCrop,
    freeTextCrop,
    setFreeTextCrop,
    isCropPickerOpen,
    setIsCropPickerOpen,
    newPestType,
    pestSuggestions,
    isPestSuggestionsOpen,
    newSeverity,
    setNewSeverity,
    newDate,
    newNotes,
    setNewNotes,
    newPhoto,
    setNewPhoto,
    savingDetection,
    saveDetectionError,
    isCalendarOpen,
    setIsCalendarOpen,
    calendarDate,
    setCalendarDate,
    calendarYear,
    calendarMonth,
    isYearPickerOpen,
    setIsYearPickerOpen,
    handleSelectPestSuggestion,
    handlePestTypeChange,
    handlePestTypeFocus,
    handlePickPhoto,
    handleSaveDetection,
    handlePrevMonth,
    handleNextMonth,
    handleApplyCalendarDate,
    handleSelectYear,
  };
}

export type ReportFormState = ReturnType<typeof useReportForm>;
